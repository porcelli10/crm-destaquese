import { QueryInterface, DataTypes } from "sequelize";

// Flag por conexão (canal uazapi) que decide se mensagens de GRUPO aparecem no
// CRM. Default false (comportamento atual: grupos ignorados). Mesmo ligada, as
// mensagens de grupo NUNCA são encaminhadas ao agente externo.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "importGroups", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Whatsapps", "importGroups");
  }
};
