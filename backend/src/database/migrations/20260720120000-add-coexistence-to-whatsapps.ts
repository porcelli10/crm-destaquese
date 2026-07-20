import { QueryInterface, DataTypes } from "sequelize";

// Flag por conexão (canal official) que marca a Coexistência da Meta: o número
// continua rodando no app WhatsApp Business enquanto também responde pela Cloud
// API. Muda dois comportamentos: o Embedded Signup usa o featureType
// "whatsapp_business_app_onboarding" e o passo POST /{phone-number-id}/register
// é PULADO (o número já está registrado pelo app do celular).

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "officialCoexistence", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Whatsapps", "officialCoexistence");
  }
};
