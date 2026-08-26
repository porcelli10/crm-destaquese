import { QueryInterface } from "sequelize";

// Cada empresa que já tem quadro ganha o funil "Principal", com as colunas que
// ela já usava. Ninguém abre o Kanban e encontra o quadro vazio.
//
// **Não carimba `Tickets` nem `Whatsapps`, de propósito.** Nulo nos dois quer
// dizer "o padrão da empresa" (ver a migration anterior), e o padrão é este
// "Principal" — recém-criado com posição 0 e o único que existe. Escrever em
// 39 mil atendimentos para chegar ao mesmo comportamento seria risco sem
// contrapartida.
//
// Medido em 2026-08-26: 20 empresas têm coluna de Kanban, de 4 a 9 colunas cada.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(`
      INSERT INTO "Pipelines" ("companyId", "name", "position", "createdAt", "updatedAt")
      SELECT DISTINCT t."companyId", 'Principal', 0, NOW(), NOW()
        FROM "Tags" t
       WHERE t."kanban" = 1
         AND NOT EXISTS (
           SELECT 1 FROM "Pipelines" p
            WHERE p."companyId" = t."companyId" AND p."name" = 'Principal'
         );
    `);

    await queryInterface.sequelize.query(`
      UPDATE "Tags" t
         SET "pipelineId" = p."id"
        FROM "Pipelines" p
       WHERE p."companyId" = t."companyId"
         AND p."name" = 'Principal'
         AND t."kanban" = 1
         AND t."pipelineId" IS NULL;
    `);

    // O fechamento por valor era `Settings.kanbanClosedTagId`, uma escolha por
    // EMPRESA. Vira do funil — "Fechado" do funil de vendas não é o "Serviço
    // finalizado" da assistência.
    //
    // A chave antiga NÃO é apagada: se este deploy for revertido, o serviço
    // volta a lê-la e o fechamento continua funcionando. Ela fica órfã, e uma
    // linha órfã em `Settings` é mais barata que um recurso que some.
    await queryInterface.sequelize.query(`
      UPDATE "Pipelines" p
         SET "closedTagId" = tg."id"
        FROM "Settings" s
        JOIN "Tags" tg
          ON tg."id" = NULLIF(regexp_replace(s."value", '[^0-9]', '', 'g'), '')::int
         AND tg."kanban" = 1
       WHERE s."key" = 'kanbanClosedTagId'
         AND s."companyId" = p."companyId"
         AND tg."companyId" = p."companyId"
         AND p."closedTagId" IS NULL;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    // Só desfaz o vínculo e apaga o que esta migration criou. As colunas em si
    // são das outras migrations.
    await queryInterface.sequelize.query(`
      UPDATE "Tags" SET "pipelineId" = NULL
       WHERE "pipelineId" IN (SELECT "id" FROM "Pipelines" WHERE "name" = 'Principal');
    `);
    await queryInterface.sequelize.query(
      `DELETE FROM "Pipelines" WHERE "name" = 'Principal';`
    );
  }
};
