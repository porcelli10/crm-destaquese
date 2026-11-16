import { QueryInterface, DataTypes } from "sequelize";

/*
 * Entrega e busca com motoboy, acompanhadas ao vivo pelo cliente
 * (2026-11-16).
 *
 * - `Couriers`: o motoboy (funcionário da loja). `trackerToken` é o
 *   "Device identifier" que vai no app Traccar Client — 128 bits, único no
 *   sistema inteiro, porque a rota que recebe as posições é pública e é por
 *   ele que se sabe de quem é a posição.
 * - `Deliveries`: uma entrega OU busca. `publicToken` é o link do cliente.
 * - `CourierPositions`: a trajetória. Só é gravada enquanto o motoboy tem
 *   entrega em andamento — fora disso a posição é descartada (LGPD).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    const empresa = {
      type: DataTypes.INTEGER,
      references: { model: "Companies", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "CASCADE",
      allowNull: false
    };

    await queryInterface.createTable("Couriers", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: empresa,
      name: { type: DataTypes.STRING, allowNull: false },
      phone: { type: DataTypes.STRING, allowNull: true },
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      trackerToken: { type: DataTypes.STRING, allowNull: false },
      lastLat: { type: DataTypes.DOUBLE, allowNull: true },
      lastLng: { type: DataTypes.DOUBLE, allowNull: true },
      lastAt: { type: DataTypes.DATE, allowNull: true },
      lastBattery: { type: DataTypes.INTEGER, allowNull: true },
      lastSpeed: { type: DataTypes.DOUBLE, allowNull: true },
      lastBearing: { type: DataTypes.DOUBLE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("Couriers", ["trackerToken"], {
      unique: true,
      name: "couriers_tracker_token"
    });
    await queryInterface.addIndex("Couriers", ["companyId"], { name: "couriers_company" });

    await queryInterface.createTable("Deliveries", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: empresa,
      number: { type: DataTypes.INTEGER, allowNull: false },
      // "entrega" (loja → cliente) | "busca" (busca o aparelho no cliente)
      kind: { type: DataTypes.STRING, allowNull: false, defaultValue: "entrega" },
      // aguardando | a_caminho | chegando | concluida | cancelada
      status: { type: DataTypes.STRING, allowNull: false, defaultValue: "aguardando" },
      courierId: {
        type: DataTypes.INTEGER,
        references: { model: "Couriers", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      serviceOrderId: {
        type: DataTypes.INTEGER,
        references: { model: "ServiceOrders", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      customerName: { type: DataTypes.STRING, allowNull: true },
      customerPhone: { type: DataTypes.STRING, allowNull: true },
      address: { type: DataTypes.TEXT, allowNull: true },
      destLat: { type: DataTypes.DOUBLE, allowNull: true },
      destLng: { type: DataTypes.DOUBLE, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      publicToken: { type: DataTypes.STRING, allowNull: false },
      startedAt: { type: DataTypes.DATE, allowNull: true },
      arrivingAt: { type: DataTypes.DATE, allowNull: true },
      finishedAt: { type: DataTypes.DATE, allowNull: true },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("Deliveries", ["companyId", "number"], {
      unique: true,
      name: "deliveries_company_number"
    });
    await queryInterface.addIndex("Deliveries", ["publicToken"], {
      unique: true,
      name: "deliveries_public_token"
    });
    await queryInterface.addIndex("Deliveries", ["courierId", "status"], {
      name: "deliveries_courier_status"
    });
    await queryInterface.addIndex("Deliveries", ["companyId", "status"], {
      name: "deliveries_company_status"
    });

    await queryInterface.createTable("CourierPositions", {
      id: { type: DataTypes.BIGINT, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: empresa,
      courierId: {
        type: DataTypes.INTEGER,
        references: { model: "Couriers", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      lat: { type: DataTypes.DOUBLE, allowNull: false },
      lng: { type: DataTypes.DOUBLE, allowNull: false },
      speed: { type: DataTypes.DOUBLE, allowNull: true },
      bearing: { type: DataTypes.DOUBLE, allowNull: true },
      accuracy: { type: DataTypes.DOUBLE, allowNull: true },
      battery: { type: DataTypes.INTEGER, allowNull: true },
      recordedAt: { type: DataTypes.DATE, allowNull: false },
      createdAt: { type: DataTypes.DATE, allowNull: false }
    });
    await queryInterface.addIndex("CourierPositions", ["courierId", "recordedAt"], {
      name: "courier_positions_courier_time"
    });
    await queryInterface.addIndex("CourierPositions", ["recordedAt"], {
      name: "courier_positions_time"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("CourierPositions");
    await queryInterface.dropTable("Deliveries");
    await queryInterface.dropTable("Couriers");
  }
};
