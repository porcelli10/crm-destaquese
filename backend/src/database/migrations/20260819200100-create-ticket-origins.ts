import { QueryInterface, DataTypes } from "sequelize";

// De onde o lead veio, quando a origem NÃO vem da plataforma.
//
// ## Por que não é uma coluna a mais em `TicketReferrals`
//
// Aquela tabela é o referral da Meta, e é ela que alimenta o
// `SendTicketConversionService`. A trava contra Purchase duplicado mora lá
// (`conversionSentAt` gravado ANTES do envio e revertido na falha), e a Meta
// não deduplica evento de Business Messaging: evento falso não se apaga, já
// entrou na otimização da campanha. Acomodar Google ali trocaria uma migration
// por risco de conversão duplicada em produção.
//
// Há também um conflito concreto: `SaveTicketReferralService` desiste se o
// ticket já tem linha. Uma origem de texto gravada primeiro bloquearia o
// referral da Meta que chegasse depois.
//
// ## Precedência
//
// Havendo os dois, o referral da Meta vence. Ele vem da plataforma; isto aqui
// vem de um texto que o cliente podia ter apagado antes de enviar.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TicketOrigins", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // A regra que reconheceu. `SET NULL`: apagar uma regra não pode apagar
      // a origem já atribuída a milhares de atendimentos — por isso
      // `plataforma`, `campanha` e `marcador` são COPIADOS para cá em vez de
      // lidos por join. A origem de um atendimento é um fato do dia em que
      // ele nasceu, e não deve mudar porque alguém renomeou a campanha depois.
      ruleId: {
        type: DataTypes.INTEGER,
        references: { model: "LeadOriginRules", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      plataforma: {
        type: DataTypes.STRING,
        allowNull: false
      },
      campanha: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // A frase normalizada que casou. É o que permite refazer a atribuição
      // sem reler as mensagens.
      marcador: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      // O id do clique (`gclid` do Google). Nulo hoje: só existe quando a
      // landing page passar a registrar o clique — ver a fatia 2 do desenho.
      // A coluna nasce junto porque a fatia 2 é decidida, e acrescentá-la
      // depois obrigaria a uma segunda migration para um campo de uma palavra.
      clickId: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    });

    // Uma origem por atendimento. É também o que torna a gravação idempotente:
    // o backfill pode rodar de novo sem duplicar nada.
    await queryInterface.addIndex("TicketOrigins", ["ticketId"], {
      unique: true,
      name: "ticket_origins_ticket_id_unique"
    });

    // O relatório agrupa por plataforma/campanha dentro da empresa.
    await queryInterface.addIndex("TicketOrigins", [
      "companyId",
      "plataforma",
      "campanha"
    ]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketOrigins");
  }
};
