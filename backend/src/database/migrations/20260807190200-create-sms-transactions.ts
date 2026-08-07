import { QueryInterface, DataTypes } from "sequelize";

/**
 * Extrato do saldo de SMS. Toda entrada e toda saída viram uma linha.
 *
 * Existe para responder "para onde foram meus créditos?" sem ninguém abrir
 * log de container. Numa revenda essa pergunta é feita com dinheiro na mesa,
 * e "confie no número que está na tela" não é resposta.
 *
 * `segments` é sempre POSITIVO; quem dá o sinal é o `type`. Guardar negativo
 * em débito parece elegante e produz somas erradas na primeira vez que alguém
 * esquecer o sinal num relatório.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SmsTransactions", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /** credit | debit | refund */
      type: {
        type: DataTypes.STRING,
        allowNull: false
      },
      segments: {
        type: DataTypes.INTEGER,
        allowNull: false
      },
      /** saldo depois desta linha, para conferir o extrato sem recalcular */
      balanceAfter: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      description: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      campaignId: {
        type: DataTypes.INTEGER,
        references: { model: "Campaigns", key: "id" },
        onUpdate: "CASCADE",
        // SET NULL, não CASCADE: apagar a campanha não pode apagar o extrato
        // financeiro dela. O crédito foi gasto de verdade.
        onDelete: "SET NULL",
        allowNull: true
      },
      /** quem liberou o crédito (super admin), quando for entrada manual */
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: DataTypes.NOW
      }
    });

    // O extrato é sempre lido por empresa e do mais novo para o mais velho,
    // e o consumo do dia (para o teto diário) é uma soma por data.
    await queryInterface.addIndex("SmsTransactions", ["companyId", "createdAt"]);
  },

  down: (queryInterface: QueryInterface) =>
    queryInterface.dropTable("SmsTransactions")
};
