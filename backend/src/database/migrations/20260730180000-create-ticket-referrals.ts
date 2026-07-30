import { QueryInterface, DataTypes } from "sequelize";

// Origem do atendimento em anúncio Click-to-WhatsApp.
//
// A Meta manda um objeto `referral` junto da PRIMEIRA mensagem de quem clicou
// num anúncio do Facebook ou Instagram. É o único elo entre o anúncio e a
// conversa — e ele vem uma vez só, na abertura. Por isso guardamos em tabela
// própria, e não recalculamos depois: se perdermos, não há como reconstruir.
//
// Uma linha por ticket (índice único): a conversa nasce de um anúncio só. O
// mesmo contato voltando por outro anúncio abre outro ticket, com outra linha.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TicketReferrals", {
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
      // Id do anúncio na Meta (`referral.source_id`). É a chave para buscar
      // gasto e desempenho na API de Marketing.
      sourceId: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // "ad" ou "post". Post orgânico também gera referral.
      sourceType: {
        type: DataTypes.STRING,
        allowNull: true
      },
      sourceUrl: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      headline: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      body: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      mediaType: {
        type: DataTypes.STRING,
        allowNull: true
      },
      // Id do clique. É o que a Conversions API exige para devolver a venda
      // à Meta e fechar o ciclo de otimização.
      ctwaClid: {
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

    await queryInterface.addIndex("TicketReferrals", ["ticketId"], {
      unique: true,
      name: "ticket_referrals_ticket_id_unique"
    });

    // O relatório agrupa por anúncio dentro da empresa e corta por período.
    await queryInterface.addIndex("TicketReferrals", [
      "companyId",
      "sourceId"
    ]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketReferrals");
  }
};
