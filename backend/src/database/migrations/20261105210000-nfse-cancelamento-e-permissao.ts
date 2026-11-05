import { QueryInterface, DataTypes } from "sequelize";

/**
 * Fase 4 da NFS-e (2026-11-05): cancelamento e a permissão de atendente.
 *
 * - `ServiceInvoices`: status ganha `cancelada`; o evento de cancelamento
 *   ASSINADO e a resposta do portal ficam guardados como o resto do XML (5
 *   anos). A nota cancelada sai do índice parcial `service_invoices_uma_por_os`
 *   (que só olha processando/autorizada), e é isso que libera a O.S. para uma
 *   nota nova.
 * - `FiscalSettings.permitirAtendentes`: nasce FALSE — emitir nota fiscal fica
 *   com o admin até a empresa decidir o contrário.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "ServiceInvoices",
        "canceladaEm",
        { type: DataTypes.DATE, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "ServiceInvoices",
        "motivoCancelamento",
        { type: DataTypes.TEXT, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "ServiceInvoices",
        "eventoCancelamentoXml",
        { type: DataTypes.TEXT, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "FiscalSettings",
        "permitirAtendentes",
        { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
        { transaction }
      );
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeColumn("ServiceInvoices", "canceladaEm", { transaction });
      await queryInterface.removeColumn("ServiceInvoices", "motivoCancelamento", { transaction });
      await queryInterface.removeColumn("ServiceInvoices", "eventoCancelamentoXml", { transaction });
      await queryInterface.removeColumn("FiscalSettings", "permitirAtendentes", { transaction });
    });
  }
};
