import { QueryInterface } from "sequelize";

/*
 * "Fechado" e "Serviço finalizado" são coluna de fechamento na base inteira
 * (23/11/2026, decisão do Fabio). Grava o papel 'closed' nas que estão SEM
 * papel; a que já tem papel escolhido (inclusive 'lost' ou 'other') não é
 * tocada. Nome exato, sem maiúscula, acento nem espaço sobrando: é a mesma
 * régua de `papelPadraoPeloNome`, que faz as colunas novas nascerem assim.
 *
 * Os relatórios já liam essas colunas pelo nome, então o número deles não
 * muda: o que muda é a tela do Kanban, que passa a mostrar a coluna como
 * fechamento em vez de "não definido".
 */
const NOME_NORMALIZADO = `lower(regexp_replace(btrim(translate("name", 'çÇ', 'cc')), '\s+', ' ', 'g'))`;

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      UPDATE "Tags" SET "papel" = 'closed'
       WHERE "kanban" = 1
         AND "papel" IS NULL
         AND ${NOME_NORMALIZADO} IN ('fechado', 'servico finalizado')
    `);
  },

  // Não há como saber quais estavam sem papel antes; o backup do deploy guarda.
  down: async () => {}
};
