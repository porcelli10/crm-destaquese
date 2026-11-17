import { QueryInterface, DataTypes } from "sequelize";

/*
 * Fotos do aparelho usado, tiradas na COMPRA (estado em que a loja recebeu) e
 * na VENDA (estado em que o cliente levou). Vão no anexo do termo de cada um.
 *
 * O arquivo mora na raiz de `public/` (o bind mount da mídia) e a coluna guarda
 * só o NOME, como `Messages.mediaUrl`. Apagar o aparelho leva as fotos junto
 * (CASCADE): sem aparelho elas não descrevem nada.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("UsedDevicePhotos", {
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
      // "compra" | "venda"
      stage: { type: DataTypes.STRING, allowNull: false },
      fileName: { type: DataTypes.STRING, allowNull: false },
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
    await queryInterface.addIndex("UsedDevicePhotos", ["usedDeviceId", "stage"], {
      name: "used_device_photos_device_stage"
    });
  },
  down: (queryInterface: QueryInterface) => queryInterface.dropTable("UsedDevicePhotos")
};
