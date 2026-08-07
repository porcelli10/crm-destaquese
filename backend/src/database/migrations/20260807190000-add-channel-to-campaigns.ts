import { QueryInterface, DataTypes } from "sequelize";

/**
 * Campanha passa a saber por qual meio dispara.
 *
 * Até aqui o disparador em `queues.ts` era Baileys puro (`GetWhatsappWbot` +
 * `wbot.sendMessage`), sem passar pelo `SendWhatsAppMessage`. O SMS é o
 * primeiro canal a exigir que essa escolha exista.
 *
 * Default `whatsapp`: toda campanha que já existe continua fazendo exatamente
 * o que fazia. Coluna nova sem default aqui viraria campanha sem canal, e o
 * worker não saberia o que fazer com ela.
 */
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.addColumn("Campaigns", "channel", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "whatsapp"
    }),

  down: (queryInterface: QueryInterface) =>
    queryInterface.removeColumn("Campaigns", "channel")
};
