import { QueryInterface, DataTypes } from "sequelize";

/*
 * Aparelhos usados: compra, estoque por IMEI, custos agregados e venda
 * (2026-11-16, pedido da Oficial TI).
 *
 * - `UsedDevices`: UMA linha por aparelho físico. O valor pago ao vendedor é o
 *   custo base; a venda grava preço, comprador e data na mesma linha. Comprar
 *   de novo um aparelho já vendido (o cliente devolveu, a loja recomprou) é
 *   uma linha NOVA — cada passagem pela loja tem custo e lucro próprios.
 * - `UsedDeviceCosts`: o que foi gasto no aparelho antes de revender (peça do
 *   estoque ou custo avulso). Custo total = base + soma destas linhas.
 *
 * O IMEI é único entre os aparelhos DISPONÍVEIS da empresa (índice parcial):
 * o mesmo IMEI pode aparecer de novo depois de vendido ou cancelado.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("UsedDevices", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      number: { type: DataTypes.INTEGER, allowNull: false },
      status: { type: DataTypes.STRING, allowNull: false, defaultValue: "disponivel" },

      brand: { type: DataTypes.STRING, allowNull: true },
      model: { type: DataTypes.STRING, allowNull: true },
      capacity: { type: DataTypes.STRING, allowNull: true },
      color: { type: DataTypes.STRING, allowNull: true },
      imei1: { type: DataTypes.STRING, allowNull: true },
      imei2: { type: DataTypes.STRING, allowNull: true },
      batteryHealth: { type: DataTypes.INTEGER, allowNull: true },
      accessories: { type: DataTypes.TEXT, allowNull: true },
      accessoriesOther: { type: DataTypes.STRING, allowNull: true },
      conditions: { type: DataTypes.TEXT, allowNull: true },
      technicalNote: { type: DataTypes.TEXT, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },

      purchasePrice: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      purchasedAt: { type: DataTypes.DATE, allowNull: true },
      sellerName: { type: DataTypes.STRING, allowNull: true },
      sellerDocument: { type: DataTypes.STRING, allowNull: true },
      sellerRg: { type: DataTypes.STRING, allowNull: true },
      sellerPhone: { type: DataTypes.STRING, allowNull: true },
      sellerAddress: { type: DataTypes.TEXT, allowNull: true },
      sellerContactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      purchaseEntryId: { type: DataTypes.INTEGER, allowNull: true },
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      askingPrice: { type: DataTypes.DECIMAL(10, 2), allowNull: true },

      salePrice: { type: DataTypes.DECIMAL(10, 2), allowNull: true },
      soldAt: { type: DataTypes.DATE, allowNull: true },
      buyerName: { type: DataTypes.STRING, allowNull: true },
      buyerDocument: { type: DataTypes.STRING, allowNull: true },
      buyerRg: { type: DataTypes.STRING, allowNull: true },
      buyerPhone: { type: DataTypes.STRING, allowNull: true },
      buyerAddress: { type: DataTypes.TEXT, allowNull: true },
      buyerContactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      salePaymentMethod: { type: DataTypes.STRING, allowNull: true },
      saleAccessories: { type: DataTypes.TEXT, allowNull: true },
      warrantyDays: { type: DataTypes.INTEGER, allowNull: true },
      saleEntryId: { type: DataTypes.INTEGER, allowNull: true },
      soldByUserId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("UsedDevices", ["companyId", "number"], {
      unique: true,
      name: "used_devices_company_number"
    });
    await queryInterface.addIndex("UsedDevices", ["companyId", "status"], {
      name: "used_devices_company_status"
    });
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "used_devices_company_imei_disponivel"
         ON "UsedDevices" ("companyId", "imei1")
       WHERE status = 'disponivel' AND "imei1" IS NOT NULL AND "imei1" <> ''`
    );

    await queryInterface.createTable("UsedDeviceCosts", {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      usedDeviceId: {
        type: DataTypes.INTEGER,
        references: { model: "UsedDevices", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // "estoque" (peça baixada do estoque) | "avulso" (serviço de terceiro, peça comprada fora)
      kind: { type: DataTypes.STRING, allowNull: false, defaultValue: "avulso" },
      productId: {
        type: DataTypes.INTEGER,
        references: { model: "Products", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      description: { type: DataTypes.STRING, allowNull: false },
      quantity: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 1 },
      unitCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      totalCost: { type: DataTypes.DECIMAL(10, 2), allowNull: false, defaultValue: 0 },
      financialEntryId: { type: DataTypes.INTEGER, allowNull: true },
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

    await queryInterface.addIndex("UsedDeviceCosts", ["usedDeviceId"], {
      name: "used_device_costs_device"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("UsedDeviceCosts");
    await queryInterface.dropTable("UsedDevices");
  }
};
