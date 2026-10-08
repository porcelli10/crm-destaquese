import { QueryInterface, DataTypes } from "sequelize";

/**
 * Observações e fotos do aparelho na entrada da O.S.
 *
 * - `entryNotes`: texto livre ao lado do checklist.
 * - `entryPhotos`: JSON com os NOMES dos arquivos em public/ (a URL é montada
 *   no frontend, como em Messages.mediaUrl).
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("ServiceOrders", "entryNotes", {
      type: DataTypes.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn("ServiceOrders", "entryPhotos", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("ServiceOrders", "entryNotes");
    await queryInterface.removeColumn("ServiceOrders", "entryPhotos");
  }
};
