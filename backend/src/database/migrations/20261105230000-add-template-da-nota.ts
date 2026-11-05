import { QueryInterface, DataTypes } from "sequelize";

/**
 * O template que leva o PDF da NFS-e quando a janela de 24h está fechada.
 * Nulo = não configurado: fora da janela a tela continua mandando baixar o
 * PDF. Mesma razão do template da O.S. nascer desligado — template custa
 * conversa iniciada pela empresa e depende de aprovação da Meta.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.addColumn(
        "FiscalSettings",
        "templateNotaNome",
        { type: DataTypes.STRING, allowNull: true },
        { transaction }
      );
      await queryInterface.addColumn(
        "FiscalSettings",
        "templateNotaIdioma",
        { type: DataTypes.STRING, allowNull: false, defaultValue: "pt_BR" },
        { transaction }
      );
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.transaction(async transaction => {
      await queryInterface.removeColumn("FiscalSettings", "templateNotaNome", { transaction });
      await queryInterface.removeColumn("FiscalSettings", "templateNotaIdioma", { transaction });
    });
  }
};
