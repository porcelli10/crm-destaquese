import { QueryInterface, DataTypes } from "sequelize";

/*
 * Aparelhos usados além do celular (2026-11-18, Mac Fix): o tipo do aparelho e
 * os ciclos de bateria do notebook. Os que já existem são celulares — é o
 * padrão, e é o que eles são. Para notebook, `imei1` guarda o NÚMERO DE SÉRIE.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("UsedDevices", "deviceType", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "celular"
    });
    await queryInterface.addColumn("UsedDevices", "batteryCycles", {
      type: DataTypes.INTEGER,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("UsedDevices", "batteryCycles");
    await queryInterface.removeColumn("UsedDevices", "deviceType");
  }
};
