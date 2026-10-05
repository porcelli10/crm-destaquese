import { QueryInterface, DataTypes } from "sequelize";

// Canal Messenger nativo (Messenger Platform, pela Página do Facebook).
// Usado quando Whatsapps.channel === "messenger".
//
// Não confundir com o canal "hub" + hubChannel "facebook", que passa pelo
// intermediário NotificaMe.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    // Id da Página: é o `entry.id` do webhook e o `{page-id}` do envio — a chave
    // que liga um evento recebido a esta conexão.
    await queryInterface.addColumn("Whatsapps", "messengerPageId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Whatsapps", "messengerPageName", {
      type: DataTypes.STRING,
      allowNull: true
    });
    // Token da Página. Obtido de um token de usuário de longa duração, não expira.
    await queryInterface.addColumn("Whatsapps", "messengerPageToken", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Whatsapps", "messengerPageId");
    await queryInterface.removeColumn("Whatsapps", "messengerPageName");
    await queryInterface.removeColumn("Whatsapps", "messengerPageToken");
  }
};
