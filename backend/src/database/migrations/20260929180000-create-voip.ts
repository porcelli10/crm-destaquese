import { QueryInterface, DataTypes } from "sequelize";

/**
 * Ligar de dentro do CRM, pela Directcall (2026-09-29).
 *
 * ## A conta é DA LOJA (BYOA), como a do SMS
 *
 * Decisão do Fabio: cada empresa conecta a própria conta na Directcall e paga
 * a ela direto. A Destaque-se não revende minuto nem custodia saldo — a mesma
 * decisão que tirou a revenda de SMS em 2026-09-02.
 *
 * ## O segredo fica em tabela própria, e cifrado
 *
 * `clientSecret` passa por `helpers/segredoDeIntegracao` (AES-256-GCM): com
 * ele e o `clientId`, qualquer um liga às custas da loja. Nunca em `Settings`,
 * que `GET /settings` entrega a qualquer usuário logado.
 *
 * ## `Calls`: uma linha por ligação
 *
 * `externalId` é o `callerid` que a Directcall devolve ao iniciar. É único por
 * empresa (índice parcial — nulo enquanto a Directcall não respondeu), para o
 * mesmo aviso de status não gerar duas linhas. `recordingUrl` guarda SÓ o
 * link: por decisão do Fabio a gravação não é copiada para o disco (o disco é
 * o teto desta VPS), e o link da Directcall vale 90 dias.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("VoipIntegrations", {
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
      provider: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "directcall"
      },
      clientId: { type: DataTypes.STRING, allowNull: false },
      /** Cifrado — ver `helpers/segredoDeIntegracao`. */
      clientSecret: { type: DataTypes.TEXT, allowNull: false },
      /** Gravar as ligações feitas pelo CRM (parâmetro `gravar` da Directcall). */
      record: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
      /** O token do endereço público de status — prova de qual empresa é o aviso. */
      webhookToken: { type: DataTypes.STRING, allowNull: false },
      /** O `code` que a Directcall devolve ao cadastrar o callback. */
      callbackCode: { type: DataTypes.STRING, allowNull: true },
      lastError: { type: DataTypes.TEXT, allowNull: true },
      lastCheckedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("VoipIntegrations", ["webhookToken"], {
      unique: true,
      name: "voip_integrations_webhook_token"
    });

    await queryInterface.createTable("Calls", {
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
      /** SET NULL: apagar o atendimento não apaga o registro da ligação. */
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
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
      provider: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "directcall"
      },
      externalId: { type: DataTypes.STRING, allowNull: true },
      origin: { type: DataTypes.STRING, allowNull: false },
      destination: { type: DataTypes.STRING, allowNull: false },
      /** iniciando · chamando · atendida · encerrada · nao_atendida · falhou */
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "iniciando"
      },
      /** O último status cru da Directcall, para quem depura. */
      rawStatus: { type: DataTypes.STRING, allowNull: true },
      answeredAt: { type: DataTypes.DATE, allowNull: true },
      endedAt: { type: DataTypes.DATE, allowNull: true },
      durationSec: { type: DataTypes.INTEGER, allowNull: true },
      cost: { type: DataTypes.DECIMAL(10, 4), allowNull: true },
      recordingUrl: { type: DataTypes.TEXT, allowNull: true },
      failureReason: { type: DataTypes.TEXT, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX calls_company_external_id
         ON "Calls" ("companyId", "externalId")
         WHERE "externalId" IS NOT NULL`
    );
    await queryInterface.addIndex("Calls", ["ticketId"], {
      name: "calls_ticket_id"
    });
    await queryInterface.addIndex("Calls", ["companyId", "createdAt"], {
      name: "calls_company_created"
    });

    /**
     * O celular do atendente: é ele que a Directcall chama primeiro, e só
     * quando ele atende é que o cliente é chamado.
     */
    await queryInterface.addColumn("Users", "voipPhone", {
      type: DataTypes.STRING,
      allowNull: true,
      defaultValue: null
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Users", "voipPhone");
    await queryInterface.dropTable("Calls");
    await queryInterface.dropTable("VoipIntegrations");
  }
};
