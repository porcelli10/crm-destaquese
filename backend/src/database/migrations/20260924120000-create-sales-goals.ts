import { QueryInterface, DataTypes } from "sequelize";

/**
 * Metas de venda por vendedor, por mês (2026-09-24).
 *
 * Uma linha por (empresa, vendedor, mês). `month` é "AAAA-MM" em texto: a meta
 * é do MÊS, não de um instante, e um DATE convidaria a comparar com fuso — o
 * dia 1º à meia-noite UTC já é o mês anterior no Brasil.
 *
 * Os dois alvos são opcionais e independentes: há loja que cobra só valor e
 * loja que cobra só quantidade. NULO é "sem meta nesse número", e é diferente
 * de zero.
 *
 * `userId` é CASCADE: apagar o usuário apaga as metas dele — uma meta sem
 * vendedor não descreve nada. O que ele vendeu continua nos tickets.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SalesGoals", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      userId: {
        type: DataTypes.INTEGER,
        allowNull: false,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE"
      },
      month: { type: DataTypes.STRING(7), allowNull: false },
      valueTarget: { type: DataTypes.DECIMAL(12, 2), allowNull: true },
      countTarget: { type: DataTypes.INTEGER, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("SalesGoals", ["companyId", "userId", "month"], {
      unique: true,
      name: "sales_goals_company_user_month"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("SalesGoals");
  }
};
