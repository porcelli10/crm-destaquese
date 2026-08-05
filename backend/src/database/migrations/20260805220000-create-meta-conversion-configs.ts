import { QueryInterface, DataTypes } from "sequelize";

// Destino próprio para as conversões: dataset (pixel) + token do Gerenciador
// de Eventos, por empresa.
//
// Existe porque o caminho oficial (dataset criado na WABA com token de
// Anúncios) depende de `whatsapp_business_manage_events`, que passa por App
// Review da Meta. O token do Gerenciador de Eventos escreve no dataset sem
// revisão nenhuma — verificado em 2026-08-05: o POST de eventos é aceito, só
// recusa o corpo vazio.
//
// Tabela própria e não `Settings` porque aqui mora um TOKEN: `GET /settings`
// devolve tudo para qualquer usuário logado, e o token daria a estranhos o
// direito de gravar eventos falsos no dataset de anúncios da empresa.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("MetaConversionConfigs", {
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
      // Id do dataset/pixel que recebe os eventos.
      datasetId: {
        type: DataTypes.STRING,
        allowNull: false
      },
      accessToken: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      // Últimos sinais de vida, para a tela responder "está funcionando?" sem
      // ninguém abrir log de container.
      lastEventAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      lastError: {
        type: DataTypes.TEXT,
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

    // Um destino por empresa: dois seriam duas contagens da mesma venda.
    await queryInterface.addIndex("MetaConversionConfigs", ["companyId"], {
      unique: true,
      name: "meta_conversion_configs_company_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MetaConversionConfigs");
  }
};
