import { QueryInterface, DataTypes } from "sequelize";

/**
 * Razão do estoque: toda alteração de saldo vira uma linha aqui.
 *
 * `Products.stock` responde "quanto tem agora"; esta tabela responde "por que
 * tem isso" — que é a pergunta que aparece quando a contagem física não bate.
 * Sem o razão, um saldo errado é um beco: não há como saber se faltou dar
 * entrada, se saiu peça sem registrar ou se alguém digitou 10 em vez de 1.
 *
 * Espelha o desenho de `SmsTransactions`, inclusive o `balanceAfter`: o
 * extrato precisa poder ser lido linha a linha sem recalcular nada.
 *
 * ## O que cada tipo significa
 *
 * - `entrada` — chegou mercadoria (compra, devolução do cliente, ajuste para
 *   mais). Soma.
 * - `saida`   — saiu (consumo em O.S., venda, perda, quebra). Subtrai.
 * - `ajuste`  — contagem física. A quantidade gravada é a DIFERENÇA aplicada,
 *   e o `reason` costuma ser "inventário".
 *
 * `quantity` é sempre POSITIVA; quem diz a direção é o `type`. Guardar sinal
 * na quantidade convida a somar tudo e obter um resultado errado quando
 * alguém esquecer o sinal em uma linha.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("StockMovements", {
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
      productId: {
        type: DataTypes.INTEGER,
        references: { model: "Products", key: "id" },
        onUpdate: "CASCADE",
        // O movimento morre com o produto: extrato de produto inexistente não
        // se lê. O produto que saiu de linha é DESATIVADO, não apagado.
        onDelete: "CASCADE",
        allowNull: false
      },
      type: {
        type: DataTypes.STRING,
        allowNull: false
      },
      quantity: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false
      },
      /** Saldo do produto depois deste movimento. */
      balanceAfter: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      /** Custo unitário da entrada, quando informado. Base do custo médio. */
      unitCost: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: true
      },
      reason: {
        type: DataTypes.STRING,
        allowNull: true
      },
      /** Quem fez. Nulo quando foi o sistema (baixa automática da O.S.). */
      userId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /**
       * Amarra a baixa à O.S. que consumiu a peça. É o que permite responder
       * "esta peça saiu para qual conserto?" e impedir baixa repetida.
       */
      serviceOrderId: {
        type: DataTypes.INTEGER,
        references: { model: "ServiceOrders", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false
      }
    });

    await queryInterface.addIndex("StockMovements", ["companyId", "productId"], {
      name: "stock_movements_company_product_idx"
    });

    await queryInterface.addIndex("StockMovements", ["serviceOrderId"], {
      name: "stock_movements_service_order_idx"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("StockMovements");
  }
};
