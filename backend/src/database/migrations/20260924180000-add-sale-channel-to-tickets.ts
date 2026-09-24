import { QueryInterface, DataTypes } from "sequelize";

/**
 * Como a venda foi feita (2026-09-24): "ligacao", "whatsapp", "presencial" ou
 * "outro". Perguntado quando o card entra na coluna de fechamento; é daqui
 * que o relatório de vendedores conta "vendas de ligação".
 *
 * STRING e não ENUM do Postgres: acrescentar valor a enum exige ALTER TYPE, e
 * o entrypoint engole erro de migration. A lista mora em
 * `helpers/canalDaVenda.ts`. NULO = não informado — venda fechada pela API ou
 * antes desta coluna existir.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Tickets", "saleChannel", {
      type: DataTypes.STRING(20),
      allowNull: true
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Tickets", "saleChannel");
  }
};
