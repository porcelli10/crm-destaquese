import { QueryInterface, DataTypes } from "sequelize";

// Canal Telegram nativo (Bot API). Usado quando Whatsapps.channel === "telegram".
//
// Um bot por conexão. O mesmo bot atende de duas formas: o cliente fala com o
// bot (@usuario) OU o bot está ligado a uma conta Telegram Premium pelo
// Telegram Business, e responde em nome dela.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Whatsapps", "telegramBotToken", {
      type: DataTypes.TEXT,
      allowNull: true
    });
    // Id do bot (o prefixo do token): chave que liga a conexão ao webhook.
    await queryInterface.addColumn("Whatsapps", "telegramBotId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Whatsapps", "telegramBotUsername", {
      type: DataTypes.STRING,
      allowNull: true
    });
    // Segredo que o Telegram devolve no header X-Telegram-Bot-Api-Secret-Token.
    await queryInterface.addColumn("Whatsapps", "telegramWebhookSecret", {
      type: DataTypes.STRING,
      allowNull: true
    });
    // Telegram Business: conexão do bot com a conta Premium.
    await queryInterface.addColumn("Whatsapps", "telegramBusinessConnectionId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Whatsapps", "telegramBusinessUserId", {
      type: DataTypes.STRING,
      allowNull: true
    });
    await queryInterface.addColumn("Whatsapps", "telegramBusinessUsername", {
      type: DataTypes.STRING,
      allowNull: true
    });
    // Por onde a ÚLTIMA mensagem deste contato chegou: nulo = direto ao bot,
    // preenchido = pela conta Business. O envio usa isto para responder pelo
    // mesmo caminho.
    await queryInterface.addColumn("Contacts", "telegramBusinessConnectionId", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    for (const c of [
      "telegramBotToken",
      "telegramBotId",
      "telegramBotUsername",
      "telegramWebhookSecret",
      "telegramBusinessConnectionId",
      "telegramBusinessUserId",
      "telegramBusinessUsername"
    ]) {
      await queryInterface.removeColumn("Whatsapps", c);
    }
    await queryInterface.removeColumn("Contacts", "telegramBusinessConnectionId");
  }
};
