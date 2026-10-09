import { QueryInterface, DataTypes } from "sequelize";

/**
 * O PAPEL de uma coluna do Kanban para os relatórios (09/10/2026).
 *
 * Até aqui o relatório descobria as colunas pelo NOME ("agendad", "fechad",
 * "não compareceu") e por `Pipelines.closedTagId` (uma só). Na IBTECH, "8 -
 * PRONTO/ AGUARDANDO PAGAMENTO" é venda e não casa com nome nenhum; "Não
 * compareceu" é "cliente sumiu", não falta. Nome nunca chega a 99%.
 *
 * `papel` é declarado pela pessoa na tela do Kanban e tem precedência sobre o
 * nome: 'scheduled' | 'no_show' | 'closed' | 'lost' | NULL (nada).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tags", "papel", {
      type: DataTypes.STRING(20),
      allowNull: true
    });
    // A coluna de fechamento já marcada no funil vira papel 'closed': quem
    // configurou uma vez não precisa configurar de novo.
    await queryInterface.sequelize.query(`
      UPDATE "Tags" tg SET "papel" = 'closed'
        FROM "Pipelines" p
       WHERE p."closedTagId" = tg."id" AND tg."papel" IS NULL
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tags", "papel");
  }
};
