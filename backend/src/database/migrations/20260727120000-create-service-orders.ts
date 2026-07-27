import { QueryInterface, DataTypes } from "sequelize";

// Ordens de Serviço (O.S.) geradas a partir de um atendimento.
// O número é sequencial POR EMPRESA — daí o índice único (companyId, number).

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ServiceOrders", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      number: {
        type: DataTypes.INTEGER,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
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
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "aberto"
      },

      // Snapshot do cliente: o contato pode ser renomeado ou removido depois,
      // mas a O.S. impressa precisa continuar batendo com o que foi entregue.
      customerName: { type: DataTypes.STRING, allowNull: true },
      customerPhone: { type: DataTypes.STRING, allowNull: true },
      customerDocument: { type: DataTypes.STRING, allowNull: true },
      address: { type: DataTypes.TEXT, allowNull: true },

      // Equipamento
      equipmentType: { type: DataTypes.STRING, allowNull: true },
      brand: { type: DataTypes.STRING, allowNull: true },
      model: { type: DataTypes.STRING, allowNull: true },
      serialNumber: { type: DataTypes.STRING, allowNull: true },
      accessories: { type: DataTypes.TEXT, allowNull: true },
      condition: { type: DataTypes.TEXT, allowNull: true },
      devicePassword: { type: DataTypes.STRING, allowNull: true },

      // Serviço
      reportedIssue: { type: DataTypes.TEXT, allowNull: true },
      diagnosis: { type: DataTypes.TEXT, allowNull: true },
      solution: { type: DataTypes.TEXT, allowNull: true },
      internalNotes: { type: DataTypes.TEXT, allowNull: true },

      // Financeiro
      discount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      totalValue: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      paymentMethod: { type: DataTypes.STRING, allowNull: true },
      warrantyDays: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },

      // Datas do fluxo
      openedAt: { type: DataTypes.DATE, allowNull: true },
      deliveryForecast: { type: DataTypes.DATE, allowNull: true },
      approvedAt: { type: DataTypes.DATE, allowNull: true },
      closedAt: { type: DataTypes.DATE, allowNull: true },

      // JSON: [{ status, at, userId, userName }]
      statusHistory: { type: DataTypes.TEXT, allowNull: true },

      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("ServiceOrders", ["companyId", "number"], {
      unique: true,
      name: "service_orders_company_number_unique"
    });

    await queryInterface.addIndex("ServiceOrders", ["companyId", "status"], {
      name: "service_orders_company_status"
    });

    await queryInterface.addIndex("ServiceOrders", ["contactId"], {
      name: "service_orders_contact"
    });

    await queryInterface.createTable("ServiceOrderItems", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      serviceOrderId: {
        type: DataTypes.INTEGER,
        references: { model: "ServiceOrders", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      description: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // "peca" | "servico"
      type: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "servico"
      },
      quantity: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 1
      },
      unitPrice: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("ServiceOrderItems", ["serviceOrderId"], {
      name: "service_order_items_order"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ServiceOrderItems");
    await queryInterface.dropTable("ServiceOrders");
  }
};
