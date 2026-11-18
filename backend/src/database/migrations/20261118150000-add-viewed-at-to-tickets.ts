import { QueryInterface, DataTypes } from "sequelize";

/*
 * `Tickets.viewedAt` — quando alguém ABRIU a conversa com o cliente esperando
 * resposta (a última mensagem é dele). Se passar o prazo da empresa
 * (`Settings.unreadAfterViewMinutes`, padrão 10) sem ninguém responder, o job
 * `ReacenderNaoLidaService` acende o badge de não lida de novo.
 *
 * Nasce NULO em todos os atendimentos: nada é reaceso no deploy. Só conta o que
 * for aberto daqui para a frente.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "viewedAt", {
      type: DataTypes.DATE,
      allowNull: true
    });
    await queryInterface.sequelize.query(
      `CREATE INDEX IF NOT EXISTS tickets_viewed_at_pendente
         ON "Tickets" ("viewedAt") WHERE "viewedAt" IS NOT NULL`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`DROP INDEX IF EXISTS tickets_viewed_at_pendente`);
    await queryInterface.removeColumn("Tickets", "viewedAt");
  }
};
