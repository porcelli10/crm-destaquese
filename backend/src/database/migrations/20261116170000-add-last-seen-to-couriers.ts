import { QueryInterface, DataTypes } from "sequelize";

// Quando o app do motoboy falou com o CRM pela última vez, com ou sem entrega
// em andamento. Só o instante: a posição fora de entrega continua descartada.
module.exports = {
  up: (queryInterface: QueryInterface) =>
    queryInterface.addColumn("Couriers", "lastSeenAt", { type: DataTypes.DATE, allowNull: true }),
  down: (queryInterface: QueryInterface) => queryInterface.removeColumn("Couriers", "lastSeenAt")
};
