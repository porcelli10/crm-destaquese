import { QueryInterface, DataTypes } from "sequelize";

/**
 * As regras da O.S. que o agente abre no GestãoClick (2026-10-23, Rei do
 * Celular): a situação por caso (loja / motoboy / garantia), o canal de venda,
 * o centro de custo pela origem do lead, o produto de entrega, anexar as fotos
 * da conversa e a consulta de preço. JSON porque são ids de lá, por loja, e
 * todos opcionais: sem nada, a O.S. nasce como antes.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("GestaoClickIntegrations", "osRegras", {
      type: DataTypes.JSONB,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("GestaoClickIntegrations", "osRegras");
  }
};
