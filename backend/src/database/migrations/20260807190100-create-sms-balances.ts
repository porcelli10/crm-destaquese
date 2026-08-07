import { QueryInterface, DataTypes } from "sequelize";

/**
 * Saldo de SMS por empresa, em **segmentos** — não em reais.
 *
 * O provedor cobra por segmento (160 caracteres, ou 70 se a mensagem tiver
 * acento), então é essa a unidade que o cliente gasta. Guardar dinheiro aqui
 * amarraria o saldo ao preço do dia e obrigaria a reconverter tudo a cada
 * mudança de tabela do provedor.
 *
 * ## Pré-pago, sempre
 *
 * Na revenda quem paga o provedor é a Destaque-se. Saldo negativo seria SMS
 * disparado por um cliente e pago por você — por isso o débito é condicional
 * (`UPDATE ... WHERE balance >= N`) e nunca há crédito fiado.
 *
 * `dailyLimit` é o teto diário de segmentos. Existe porque a conta do provedor
 * é uma só: um cliente disparando para lista comprada derruba a reputação da
 * conta master e o SMS para para TODOS os outros clientes ao mesmo tempo.
 * Cliente novo começa com teto baixo. `0` = sem teto.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("SmsBalances", {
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
        allowNull: false,
        unique: true
      },
      balance: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      dailyLimit: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },
      /** Remetente exibido no SMS, quando o provedor permitir. */
      senderName: {
        type: DataTypes.STRING,
        allowNull: true
      },
      enabled: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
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
  },

  down: (queryInterface: QueryInterface) =>
    queryInterface.dropTable("SmsBalances")
};
