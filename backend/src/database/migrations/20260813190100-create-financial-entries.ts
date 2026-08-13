import { QueryInterface, DataTypes } from "sequelize";

/**
 * Financeiro DA LOJA: contas a receber e a pagar.
 *
 * ## Não confundir com `Invoices`
 *
 * `Invoices` é a Destaque-se cobrando o cliente pela assinatura do CRM. Esta
 * tabela é o dinheiro da LOJA — o que ela recebe do consumidor e paga ao
 * fornecedor. São dois financeiros diferentes, com donos diferentes, e a única
 * coisa que compartilham é a palavra.
 *
 * ## Uma tabela para as duas direções
 *
 * `type` diz se é `receita` ou `despesa`. Duas tabelas espelhadas dariam duas
 * implementações de tudo — listar, filtrar, marcar como pago, somar — e o
 * fluxo de caixa precisa somar as duas juntas de qualquer jeito.
 *
 * `amount` é sempre POSITIVO; quem dá o sinal é o `type`. Guardar negativo na
 * despesa convida a somar a coluna e obter um número certo por acidente e
 * errado quando alguém esquecer o sinal.
 *
 * ## `dueDate` e `paidAt` são coisas diferentes
 *
 * Vencimento é promessa; pagamento é fato. Um lançamento sem `paidAt` está em
 * aberto, e é a diferença entre os dois que responde "quanto está atrasado".
 * Marcar como pago NUNCA apaga o vencimento.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("FinancialEntries", {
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
      // "receita" | "despesa"
      type: {
        type: DataTypes.STRING,
        allowNull: false
      },
      description: {
        type: DataTypes.STRING,
        allowNull: false
      },
      category: {
        type: DataTypes.STRING,
        allowNull: true
      },
      amount: {
        type: DataTypes.DECIMAL(10, 2),
        allowNull: false,
        defaultValue: 0
      },
      dueDate: {
        type: DataTypes.DATEONLY,
        allowNull: true
      },
      paidAt: {
        type: DataTypes.DATEONLY,
        allowNull: true
      },
      paymentMethod: {
        type: DataTypes.STRING,
        allowNull: true
      },
      notes: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      /**
       * Amarra o recebimento à O.S. que o gerou. É o que permite responder
       * "esta O.S. foi paga?" sem procurar por nome de cliente, e impede que o
       * fechamento da mesma O.S. gere duas contas a receber.
       */
      serviceOrderId: {
        type: DataTypes.INTEGER,
        references: { model: "ServiceOrders", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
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
      createdAt: {
        type: DataTypes.DATE,
        allowNull: false
      },
      updatedAt: {
        type: DataTypes.DATE,
        allowNull: false
      }
    });

    await queryInterface.addIndex("FinancialEntries", ["companyId", "dueDate"], {
      name: "financial_entries_company_due_idx"
    });

    await queryInterface.addIndex("FinancialEntries", ["companyId", "paidAt"], {
      name: "financial_entries_company_paid_idx"
    });

    /*
     * Um recebimento por O.S., e só quando há O.S. Índice parcial pelo mesmo
     * motivo do `sku` do produto: NULL não colide, mas deixar explícito evita
     * que o fechamento repetido de uma O.S. crie a segunda cobrança.
     */
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX financial_entries_service_order_idx
         ON "FinancialEntries" ("serviceOrderId")
         WHERE "serviceOrderId" IS NOT NULL`
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("FinancialEntries");
  }
};
