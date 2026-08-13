import { QueryInterface, DataTypes } from "sequelize";

/**
 * Compras e fornecedores — a entrada de mercadoria do estoque.
 *
 * Até aqui a entrada era um movimento avulso digitado à mão. A compra amarra
 * as entradas de uma nota só: de quem veio, quanto custou o frete, e qual o
 * custo REAL de cada peça naquela remessa.
 *
 * ## `avgCost` no produto, e por que ele não é `costPrice`
 *
 * `costPrice` é o que o lojista DIGITOU no cadastro — a referência dele.
 * `avgCost` é o que a peça custou de verdade, ponderado pelas compras:
 *
 *     novoMedio = (saldo * medioAtual + qtdComprada * custoDaCompra)
 *                 / (saldo + qtdComprada)
 *
 * Sem o médio, a margem sai errada toda vez que o fornecedor muda de preço: o
 * lojista compra a tela por 90, depois por 130, e continua achando que lucra
 * como no primeiro lote. É a conta que responde "esse conserto deu lucro?".
 *
 * O médio é recalculado só na ENTRADA por compra. Saída não mexe nele — vender
 * não muda quanto a peça custou.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("Suppliers", {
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
      name: { type: DataTypes.STRING, allowNull: false },
      document: { type: DataTypes.STRING, allowNull: true },
      phone: { type: DataTypes.STRING, allowNull: true },
      email: { type: DataTypes.STRING, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("Suppliers", ["companyId"], {
      name: "suppliers_company_idx"
    });

    await queryInterface.createTable("Purchases", {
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
      supplierId: {
        type: DataTypes.INTEGER,
        references: { model: "Suppliers", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      /** Número da nota do fornecedor, quando houver. */
      invoiceNumber: { type: DataTypes.STRING, allowNull: true },
      /**
       * "rascunho" | "recebida"
       *
       * Só "recebida" mexe no estoque. Um rascunho é a lista do que se pretende
       * comprar; dar entrada nele encheria a prateleira de peça que não chegou.
       */
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "rascunho"
      },
      freight: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      totalValue: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      receivedAt: { type: DataTypes.DATE, allowNull: true },
      notes: { type: DataTypes.TEXT, allowNull: true },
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

    await queryInterface.addIndex("Purchases", ["companyId", "status"], {
      name: "purchases_company_status_idx"
    });

    await queryInterface.createTable("PurchaseItems", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      purchaseId: {
        type: DataTypes.INTEGER,
        references: { model: "Purchases", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      /**
       * Aqui o produto é OBRIGATÓRIO, ao contrário do item da O.S.: comprar é
       * dar entrada em estoque, e não existe entrada de coisa que não está no
       * catálogo.
       */
      productId: {
        type: DataTypes.INTEGER,
        references: { model: "Products", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      quantity: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 1
      },
      unitCost: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("PurchaseItems", ["purchaseId"], {
      name: "purchase_items_purchase_idx"
    });

    await queryInterface.addColumn("Products", "avgCost", {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 0
    });

    // O movimento passa a saber de qual compra veio.
    await queryInterface.addColumn("StockMovements", "purchaseId", {
      type: DataTypes.INTEGER,
      references: { model: "Purchases", key: "id" },
      onUpdate: "CASCADE",
      onDelete: "SET NULL",
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("StockMovements", "purchaseId");
    await queryInterface.removeColumn("Products", "avgCost");
    await queryInterface.dropTable("PurchaseItems");
    await queryInterface.dropTable("Purchases");
    await queryInterface.dropTable("Suppliers");
  }
};
