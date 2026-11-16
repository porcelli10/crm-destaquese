import { QueryInterface, DataTypes } from "sequelize";

/**
 * As variáveis `{{n}}` do template de um passo do funil, em JSON — o mesmo
 * formato da campanha (`helpers/variaveisDaCampanha`), com a origem `card`
 * (campo do card). Nulo = template sem variável, como sempre.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("MessageFunnelSteps", "templateVariables", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },
  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("MessageFunnelSteps", "templateVariables");
  }
};
