import { QueryInterface, DataTypes } from "sequelize";

/**
 * A conta da loja no InforOS (MapOS), para o agente de IA consultar O.S.
 *
 * ## Tabela propria, nunca `Settings`
 *
 * `GET /settings` devolve tudo para qualquer usuario logado, e aqui mora a
 * SENHA de um sistema que tem o cadastro inteiro da loja. E a mesma razao que
 * ja poe o token do SMS em `SmsIntegrations` e o do Minha Loja Conectada em
 * `StockIntegrations`.
 *
 * ## Uma por empresa
 *
 * Indice unico em `companyId`. Cada loja tem a propria instalacao do MapOS
 * (`raphatech.inforos.online`), com URL e login proprios — nao existe conta
 * da plataforma aqui, como no e-mail e no SMS depois do BYOA.
 *
 * ## Nao ha token: a autenticacao e SESSAO
 *
 * O MapOS nao tem API publica. O que existe e a API interna que o painel Vue
 * deles consome, autenticada por cookie de sessao. Por isso guardamos usuario
 * e senha e nao um token: a sessao cai e precisa ser refeita, e refazer exige
 * a credencial. Ver `maposClient` para o cache e o relogin.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("MaposIntegrations", {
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
      /** o endereco que o lojista digita, ex.: https://raphatech.inforos.online */
      baseUrl: { type: DataTypes.STRING, allowNull: false },
      email: { type: DataTypes.STRING, allowNull: false },
      /** nunca sai por API; a tela recebe so `hasPassword` */
      password: { type: DataTypes.STRING, allowNull: false },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /** o resultado da ultima tentativa, para a tela responder "esta
       *  funcionando?" sem ninguem abrir log de container */
      lastError: { type: DataTypes.TEXT, allowNull: true },
      lastCheckedAt: { type: DataTypes.DATE, allowNull: true },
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

    await queryInterface.addIndex("MaposIntegrations", ["companyId"], {
      name: "mapos_integrations_company",
      unique: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MaposIntegrations");
  }
};
