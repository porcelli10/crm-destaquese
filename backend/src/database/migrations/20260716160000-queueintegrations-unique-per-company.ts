import { QueryInterface } from "sequelize";

// Corrige a unicidade de QueueIntegrations: era GLOBAL em `name` e `projectName`
// (uma empresa travava os nomes das outras e o INSERT estourava um erro cru de
// duplicate key). Passa a ser por empresa: unique composto (companyId, name) e
// (companyId, projectName) — alinhado com a validação por empresa do serviço.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" DROP CONSTRAINT IF EXISTS "QueueIntegrations_name_key";'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" DROP CONSTRAINT IF EXISTS "QueueIntegrations_projectName_key";'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" ADD CONSTRAINT "queueintegrations_companyid_name_unique" UNIQUE ("companyId", "name");'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" ADD CONSTRAINT "queueintegrations_companyid_projectname_unique" UNIQUE ("companyId", "projectName");'
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" DROP CONSTRAINT IF EXISTS "queueintegrations_companyid_name_unique";'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" DROP CONSTRAINT IF EXISTS "queueintegrations_companyid_projectname_unique";'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" ADD CONSTRAINT "QueueIntegrations_name_key" UNIQUE ("name");'
    );
    await queryInterface.sequelize.query(
      'ALTER TABLE "QueueIntegrations" ADD CONSTRAINT "QueueIntegrations_projectName_key" UNIQUE ("projectName");'
    );
  }
};
