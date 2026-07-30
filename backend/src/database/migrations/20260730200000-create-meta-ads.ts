import { QueryInterface, DataTypes } from "sequelize";

// Integração com anúncios da Meta, multi-empresa.
//
// São DUAS tabelas porque os dois casos convivem:
//
//   a) o cliente tem conta de anúncios própria e conecta a dele;
//   b) a Destaque-se roda os anúncios de vários clientes pelo Business
//      Manager dela, e um token só enxerga várias contas de anúncios.
//
// Com uma tabela única, o caso (b) guardaria o MESMO token repetido em cada
// conta, e trocá-lo viraria N atualizações — sobrando uma velha, a empresa
// para de reportar sem ninguém perceber. Separando, o token tem um dono só e
// as contas apontam para ele.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    // O token. `companyId` aqui é de QUEM AUTORIZOU (o cliente ou a própria
    // Destaque-se), não de quem consome os números.
    await queryInterface.createTable("MetaCredentials", {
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
      // Nome para o humano reconhecer de qual acesso se trata.
      label: {
        type: DataTypes.STRING,
        allowNull: true
      },
      accessToken: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      // Token de usuário de longa duração vence em ~60 dias; token de usuário
      // de sistema não vence e vem nulo. Guardamos para avisar antes de parar.
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      // Id do usuário da Meta que autorizou — útil para diagnóstico.
      metaUserId: {
        type: DataTypes.STRING,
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

    // A conta de anúncios. `companyId` aqui é de QUEM CONSOME os números —
    // é por ele que o relatório filtra.
    await queryInterface.createTable("MetaAdAccounts", {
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
      credentialId: {
        type: DataTypes.INTEGER,
        references: { model: "MetaCredentials", key: "id" },
        onUpdate: "CASCADE",
        // Sem o token a conta não serve para nada: some junto.
        onDelete: "CASCADE",
        allowNull: false
      },
      // "act_123456789", como a Meta devolve.
      adAccountId: {
        type: DataTypes.STRING,
        allowNull: false
      },
      name: {
        type: DataTypes.STRING,
        allowNull: true
      },
      currency: {
        type: DataTypes.STRING,
        allowNull: true
      },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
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

    // A mesma conta de anúncios não pode ser vinculada duas vezes à mesma
    // empresa — o gasto seria contado em dobro no relatório.
    await queryInterface.addIndex(
      "MetaAdAccounts",
      ["companyId", "adAccountId"],
      { unique: true, name: "meta_ad_accounts_company_account_unique" }
    );
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MetaAdAccounts");
    await queryInterface.dropTable("MetaCredentials");
  }
};
