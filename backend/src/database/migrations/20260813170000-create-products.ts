import { QueryInterface, DataTypes } from "sequelize";

/**
 * Catálogo de produtos e peças, por empresa.
 *
 * Primeira fatia do ERP. Até aqui o item da O.S. era TEXTO LIVRE
 * (`ServiceOrderItems.description`): dava para orçar "tela iPhone 11" sem que
 * o sistema soubesse que aquilo é um produto, quanto custou ou quantas
 * existem. Sem catálogo não há saldo, não há custo e não há como saber se a
 * peça está na prateleira.
 *
 * ## O saldo mora aqui, e o razão em `StockMovements`
 *
 * `stock` é o saldo atual. Ele não é "derivado na hora" a partir dos
 * movimentos porque toda leitura de tela (lista, busca, seletor de peça no
 * orçamento) precisaria somar o histórico inteiro. O razão continua sendo a
 * verdade auditável; este campo é o valor de trabalho, e só muda por
 * `UPDATE` condicional dentro do mesmo serviço — nunca por leitura seguida de
 * escrita.
 *
 * ## Os campos fiscais entram agora, mesmo sem emissão
 *
 * `ncm`, `unit` e `origin` são exigências de nota fiscal. Não emitimos nada
 * hoje (decisão de 2026-08-13), mas acrescentá-los depois obrigaria a voltar
 * em milhares de produtos já cadastrados para preencher um a um. Nascendo
 * junto, ficam opcionais e quem quiser já preenche.
 *
 * CFOP NÃO está aqui de propósito: ele descreve a OPERAÇÃO (venda dentro do
 * estado, remessa para conserto, devolução), não o produto. O mesmo produto
 * sai com CFOP diferente dependendo do que se está fazendo com ele.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("Products", {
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
      name: {
        type: DataTypes.STRING,
        allowNull: false
      },
      /** Código interno da loja. Opcional: nem toda oficina usa. */
      sku: {
        type: DataTypes.STRING,
        allowNull: true
      },
      /** Código de barras (EAN/GTIN), para bipar no balcão. */
      barcode: {
        type: DataTypes.STRING,
        allowNull: true
      },
      category: {
        type: DataTypes.STRING,
        allowNull: true
      },
      /** Unidade comercial: UN, PC, CX, M... Também exigida na nota. */
      unit: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "UN"
      },
      /**
       * Custo e venda separados: sem o custo não há margem, e margem é o que
       * diz se o conserto valeu a pena.
       */
      costPrice: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      salePrice: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      stock: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      /** Abaixo disto a tela avisa. `0` = não avisa. */
      minStock: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      /**
       * Serviço não tem saldo: mão de obra não acaba na prateleira. O tipo
       * existe para o mesmo catálogo servir ao orçamento inteiro da O.S.
       * ("peca" | "servico"), como já faz `ServiceOrderItems.type`.
       */
      type: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "peca"
      },
      /** Fiscal — ver o cabeçalho. Sem uso enquanto não houver emissão. */
      ncm: {
        type: DataTypes.STRING,
        allowNull: true
      },
      /** Origem da mercadoria (0 = nacional ... 8), tabela da NF-e. */
      origin: {
        type: DataTypes.STRING,
        allowNull: true
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      /**
       * Produto sai de circulação sendo DESATIVADO, não apagado: ele aparece
       * em O.S. e movimentos antigos, e apagar deixaria o histórico órfão.
       */
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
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

    await queryInterface.addIndex("Products", ["companyId"], {
      name: "products_company_idx"
    });

    /*
     * O código interno é único DENTRO da empresa, e só quando existe.
     * Índice parcial: `NULL` nunca é igual a `NULL`, mas em Postgres duas
     * linhas com `sku` nulo passariam por um índice único comum — o parcial
     * deixa isso explícito e ainda economiza espaço. Mesma técnica do índice
     * de `SmsOptOuts`.
     */
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX products_company_sku_idx
         ON "Products" ("companyId", sku)
         WHERE sku IS NOT NULL AND sku <> ''`
    );

    await queryInterface.sequelize.query(
      `CREATE INDEX products_company_name_idx
         ON "Products" ("companyId", lower(name))`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("Products");
  }
};
