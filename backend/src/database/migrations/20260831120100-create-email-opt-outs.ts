import { QueryInterface, DataTypes } from "sequelize";

/**
 * Quem pediu para não receber mais e-mail.
 *
 * ## Não é simetria com o SMS: é a lei, e o e-mail é o canal mais exposto
 *
 * O descadastro do SMS existe por exigência da Anatel. No e-mail a obrigação
 * vem da LGPD (direito de revogar o consentimento, art. 8º §5º) e, na prática,
 * de algo mais imediato: **provedor de e-mail mede reclamação de spam**. Uma
 * cobrança sem link de descadastro faz o destinatário clicar em "marcar como
 * spam", que é o único botão que ele tem — e essa métrica derruba a entrega de
 * todo o domínio da loja, inclusive dos e-mails que não são cobrança.
 *
 * Ou seja: aqui o descadastro protege o próprio canal, não só o direito de
 * quem recebe.
 *
 * ## `companyId` nulo é o bloqueio global
 *
 * Com empresa = descadastro daquele remetente; **nulo** = a pessoa não quer
 * e-mail de ninguém no CRM. Mesma modelagem do `SmsOptOuts`.
 *
 * O índice é **parcial nos dois casos**, e isso não é preciosismo: em SQL
 * `NULL` nunca é igual a `NULL`, então um único índice `(companyId, email)`
 * deixaria o mesmo endereço ser bloqueado globalmente quantas vezes quisessem.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("EmailOptOuts", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      /** Nulo = bloqueio global, vale para todas as empresas do CRM. */
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: true
      },
      /** Sempre guardado em minúsculas e aparado — ver `normalizarEmail`. */
      email: { type: DataTypes.STRING, allowNull: false },
      /** "clicou em descadastrar", "pediu ao atendente", "retorno permanente". */
      reason: { type: DataTypes.STRING, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX "email_opt_outs_company_email"
        ON "EmailOptOuts" ("companyId", "email")
        WHERE "companyId" IS NOT NULL;
    `);

    await queryInterface.sequelize.query(`
      CREATE UNIQUE INDEX "email_opt_outs_global_email"
        ON "EmailOptOuts" ("email")
        WHERE "companyId" IS NULL;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("EmailOptOuts");
  }
};
