import { QueryInterface } from "sequelize";

/*
 * Resgata a coluna de fechamento que ficou numa chave que ninguém lê.
 *
 * A escolha morava em `Settings.kanbanClosedTagId`, uma por empresa, e virou
 * `Pipelines.closedTagId` quando os funis nasceram — com dois funis, o
 * "Fechado" do funil de vendas não é o "Serviço finalizado" da assistência.
 * A tela de "Configurações do pipeline" do Kanban, porém, **continuou gravando
 * na chave antiga**: o admin escolhia a coluna, a tela dizia "salvo", e nada
 * acontecia — o card não era movido ao lançar o valor, a conversão não ia para
 * a Meta, a comissão não congelava, e as vendas não contavam no relatório de
 * vendedores nem nas Metas.
 *
 * Medido na produção em 2026-09-25: **1 das 52 empresas** tinha
 * `Pipelines.closedTagId`, e a CB CONECT (25) tinha a chave antiga apontando
 * para a coluna "Fechado" do funil dela — a prova de que alguém configurou por
 * ali acreditando que valia. Esta migration entrega a escolha dela ao lugar que
 * é lido.
 *
 * Três guardas, e nenhuma é zelo:
 *
 * - **Só onde o funil está SEM coluna.** Escolha feita no lugar certo vence a
 *   que ficou na chave velha; sobrescrever seria trocar a configuração atual
 *   por uma que pode ter meses.
 * - **A coluna tem de ser do PRÓPRIO funil** (e `kanban = 1`, e da mesma
 *   empresa) — a mesma conferência que o `UpdatePipelineService` faz. Sem ela,
 *   um id de coluna de outro funil viraria uma coluna de fechamento que o
 *   quadro nunca mostra, e o defeito trocaria de forma em vez de sumir.
 * - **A chave antiga NÃO é apagada.** Ela é a rede de um rollback deste
 *   deploy, e apagá-la não devolve nada a ninguém.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.sequelize.query(`
      UPDATE "Pipelines" p
         SET "closedTagId" = CAST(s."value" AS integer),
             "updatedAt" = NOW()
        FROM "Settings" s
        JOIN "Tags" t
          ON t."id" = CAST(s."value" AS integer)
       WHERE s."key" = 'kanbanClosedTagId'
         AND s."value" ~ '^[0-9]+$'
         AND s."companyId" = p."companyId"
         AND t."companyId" = p."companyId"
         AND t."pipelineId" = p."id"
         AND t."kanban" = 1
         AND p."closedTagId" IS NULL
    `),

  /*
   * O `down` devolve a nulo só o que esta migration preencheu — e "o que ela
   * preencheu" é, por construção, o que bate com a chave antiga. Quem escolheu
   * a coluna pelo lugar certo depois do deploy não é tocado.
   */
  down: (queryInterface: QueryInterface) =>
    queryInterface.sequelize.query(`
      UPDATE "Pipelines" p
         SET "closedTagId" = NULL
        FROM "Settings" s
       WHERE s."key" = 'kanbanClosedTagId'
         AND s."value" ~ '^[0-9]+$'
         AND s."companyId" = p."companyId"
         AND p."closedTagId" = CAST(s."value" AS integer)
    `)
};
