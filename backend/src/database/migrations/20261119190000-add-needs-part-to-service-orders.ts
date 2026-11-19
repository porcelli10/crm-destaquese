import { QueryInterface, DataTypes } from "sequelize";

/**
 * "Aguardando peça" na O.S. (2026-11-19).
 *
 * Ao criar a O.S., a equipe marca que precisa pedir peça para concluir o
 * conserto. É só sinal visual + filtro: o card/lista destacam, e a tela ganha
 * um filtro "aguardando peça" para quem compra peça ver o que está parado.
 * Não notifica ninguém nem vira etapa do quadro.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "needsPart", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn("ServiceOrders", "partDescription", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "partDescription");
    await queryInterface.removeColumn("ServiceOrders", "needsPart");
  }
};
