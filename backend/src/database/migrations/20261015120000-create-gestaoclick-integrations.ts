import { QueryInterface, DataTypes } from "sequelize";

/**
 * A conta da loja no GestãoClick: o agente consulta as O.S. de lá e o CRM
 * cadastra o lead novo como cliente.
 *
 * Tabela própria e nunca `Settings` pelo motivo de sempre: `GET /settings`
 * devolve tudo a qualquer usuário logado, e aqui mora o token que lê e ESCREVE
 * no cadastro inteiro da loja. O `secretToken` entra cifrado
 * (`segredoDeIntegracao`).
 *
 * `Contacts.gestaoClickClienteId` é o vínculo do contato com o cliente de lá:
 * é o que impede cadastrar a mesma pessoa duas vezes e o que poupa procurar o
 * cliente pelo telefone a cada pergunta de O.S.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("GestaoClickIntegrations", {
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
      baseUrl: { type: DataTypes.STRING, allowNull: false },
      accessToken: { type: DataTypes.STRING, allowNull: false },
      /** cifrado; nunca sai por API */
      secretToken: { type: DataTypes.TEXT, allowNull: false },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },
      /** cadastrar todo lead novo como cliente — nasce desligado */
      cadastrarLeads: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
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

    await queryInterface.addIndex("GestaoClickIntegrations", ["companyId"], {
      name: "gestaoclick_integrations_company",
      unique: true
    });

    await queryInterface.addColumn("Contacts", "gestaoClickClienteId", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Contacts", "gestaoClickClienteId");
    await queryInterface.dropTable("GestaoClickIntegrations");
  }
};
