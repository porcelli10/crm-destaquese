import { QueryInterface, DataTypes } from "sequelize";

// A linha do tempo do atendimento: o que ACONTECEU com o ticket, além das
// mensagens.
//
// Antes disto o CRM não guardava movimentação nenhuma. `Tickets` tem só o
// estado ATUAL (status, userId, as etiquetas de agora) e `TicketTraking`
// guarda quatro carimbos agregados — dos quais `queuedAt` e `finishedAt` estão
// vazios em quase toda linha desta operação (2 e 14 de 408, medidos em
// 2026-07-30). Quem transferiu, quem devolveu para a fila, de qual coluna o
// card veio: nada disso deixava rastro, e a pergunta "por que este
// atendimento está assim?" não tinha resposta em lugar nenhum.
//
// Uma linha por acontecimento, nunca um estado que se reescreve. O passado não
// muda: se ele fosse um campo atualizado, a segunda transferência apagaria a
// primeira — que é exatamente a informação que se procura quando algo dá
// errado.
//
// **A linha do tempo começa no deploy.** Não há como reconstruir o que não foi
// gravado, e inventar evento a partir do estado atual seria afirmar uma hora
// que ninguém conhece. Atendimento anterior a 2026-08-21 aparece sem
// movimentação, e isso é honesto — mesma régua do `Messages.origin` nulo.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("TicketEvents", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      // CASCADE: evento de atendimento apagado não descreve mais nada, e o
      // `DELETE /tickets/:id` existe no menu do próprio ticket.
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // Redundante com o ticket, e de propósito: é por ele que se apaga uma
      // empresa inteira e se confere de quem é a linha sem um join.
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // `accepted`, `returned`, `closed`, `transferred`, `column_changed`.
      // Sem ENUM do Postgres: acrescentar um tipo viraria uma migration de
      // ALTER TYPE, e o vocabulário aqui vai crescer.
      type: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // Quem fez. NULO é um valor legítimo e frequente: o fechamento por
      // inatividade, a automação do Kanban e a API externa não têm pessoa por
      // trás. A tela escreve "o sistema" nesses casos, nunca um nome chutado.
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      // FOTOGRAFIA do acontecimento: nomes copiados no instante em que ele
      // aconteceu, nunca lidos por join. Mesma razão de `Tickets.closeReason` e
      // de `TicketOrigins`: renomear uma coluna do Kanban ou desativar um
      // motivo amanhã não pode reescrever o que já foi registrado. O evento
      // tem de continuar legível por si só.
      //
      // JSONB porque o formato difere por tipo (uma transferência tem de/para
      // de pessoa; uma troca de coluna, de/para de etapa) e porque uma coluna
      // por campo encheria a tabela de nulos.
      payload: {
        type: DataTypes.JSONB,
        allowNull: true
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false
      }
    });

    // A leitura é sempre "a linha do tempo DESTE atendimento, em ordem".
    await queryInterface.addIndex("TicketEvents", ["ticketId", "createdAt"], {
      name: "ticket_events_ticket_created"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("TicketEvents");
  }
};
