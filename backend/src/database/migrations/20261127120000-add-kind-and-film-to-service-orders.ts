import { QueryInterface, DataTypes } from "sequelize";

/*
 * O.S. de película (2026-11-27): o tipo da O.S. e, na de assistência, se a
 * película foi aplicada. As O.S. existentes nascem "assistencia" / sem película.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "kind", {
      type: DataTypes.STRING,
      allowNull: false,
      defaultValue: "assistencia"
    });
    await queryInterface.addColumn("ServiceOrders", "filmApplied", {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false
    });
    await queryInterface.addColumn("ServiceOrders", "filmType", {
      type: DataTypes.STRING,
      allowNull: true,
      defaultValue: null
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "filmType");
    await queryInterface.removeColumn("ServiceOrders", "filmApplied");
    await queryInterface.removeColumn("ServiceOrders", "kind");
  }
};
