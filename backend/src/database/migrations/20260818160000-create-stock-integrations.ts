import { QueryInterface, DataTypes } from "sequelize";

/**
 * Credencial da integração que alimenta o estoque de fora — hoje a API do
 * **Minha Loja Conectada**, onde a loja já controla o saldo de verdade.
 *
 * ## Por que tabela própria, e não `Settings`
 *
 * `GET /settings` devolve TUDO para qualquer usuário logado. Este token lê o
 * cadastro inteiro da loja (produtos, preços, saldo) e, na mesma API, emite
 * nota — não é informação de tela. Mesma regra já aplicada ao
 * `MetaConversionConfigs` e ao `MetaCredentials`: o token nunca volta pela
 * API, a tela recebe só `hasToken`.
 *
 * ## Uma por empresa
 *
 * Índice único em `companyId`, como em `GoogleCredentials`. O estoque da
 * empresa tem uma origem só; duas credenciais apontando para sistemas
 * diferentes fariam a última sincronização mandar, e a divergência apareceria
 * como "o saldo muda sozinho".
 *
 * `lastSyncAt` / `lastError` / `lastResult` existem para a tela responder
 * "está funcionando?" sem ninguém abrir log de container — a mesma razão dos
 * campos irmãos em `MetaConversionConfigs`.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("StockIntegrations", {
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
      /**
       * Qual sistema. Nasce com um valor só, mas trocar de fornecedor de ERP
       * é rotina — amarrar a tabela a um seria repetir o que a NotificaMe
       * representa no canal Hub.
       */
      provider: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "minhalojaconectada"
      },
      /** `https://{url-do-sistema}` — sem `/api`, sem barra no fim. */
      baseUrl: {
        type: DataTypes.STRING,
        allowNull: false
      },
      token: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /**
       * Se a sincronização sobrescreve preço de venda e custo.
       *
       * Separado do saldo de propósito: quem corrigiu um preço na tela do CRM
       * não espera perdê-lo na próxima rodada. Saldo é fato contado lá;
       * preço é decisão de alguém.
       */
      updatePrices: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /** Se produto que existe lá e não existe aqui é criado. */
      createMissing: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      lastSyncAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      lastError: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      /** Resumo em JSON da última rodada (criados, ajustados, falhas). */
      lastResult: {
        type: DataTypes.TEXT,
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

    await queryInterface.addIndex("StockIntegrations", ["companyId"], {
      name: "stock_integrations_company_idx",
      unique: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("StockIntegrations");
  }
};
