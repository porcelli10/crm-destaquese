import { QueryInterface, DataTypes } from "sequelize";

// Canal Instagram Direct nativo (Instagram Messaging API pela Graph API da
// Meta, com Facebook Login). Usado quando channel === "instagram".
//
// Não confundir com o canal "hub" + hubChannel "instagram", que fala com o
// Instagram através do intermediário NotificaMe. Aqui é direto com a Meta,
// pelo mesmo app que já atende o WhatsApp oficial.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await Promise.all([
      // Id da conta profissional do Instagram (IGSID do negócio). É o `entry.id`
      // do webhook e o `{ig-user-id}` da rota de envio — a chave que liga um
      // evento recebido a esta conexão.
      queryInterface.addColumn("Whatsapps", "instagramUserId", {
        type: DataTypes.STRING,
        allowNull: true
      }),
      // Página do Facebook vinculada à conta. O token de envio é o token DELA,
      // e é nela que inscrevemos o app para receber os webhooks.
      queryInterface.addColumn("Whatsapps", "instagramPageId", {
        type: DataTypes.STRING,
        allowNull: true
      }),
      // Page access token de longa duração.
      queryInterface.addColumn("Whatsapps", "instagramAccessToken", {
        type: DataTypes.TEXT,
        allowNull: true
      }),
      // @ da conta, só para exibição na tela de conexões.
      queryInterface.addColumn("Whatsapps", "instagramUsername", {
        type: DataTypes.STRING,
        allowNull: true
      })
    ]);
  },

  down: async (queryInterface: QueryInterface) => {
    await Promise.all([
      queryInterface.removeColumn("Whatsapps", "instagramUserId"),
      queryInterface.removeColumn("Whatsapps", "instagramPageId"),
      queryInterface.removeColumn("Whatsapps", "instagramAccessToken"),
      queryInterface.removeColumn("Whatsapps", "instagramUsername")
    ]);
  }
};
