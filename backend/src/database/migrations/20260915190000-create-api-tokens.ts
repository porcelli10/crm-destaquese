import { QueryInterface, DataTypes } from "sequelize";

/**
 * Tokens de API da EMPRESA, criados na aba API do painel.
 *
 * Até aqui a API externa só autenticava pelo token da CONEXÃO
 * (`Whatsapps.token`): quem integrava precisava abrir o menu Conexões e copiar
 * um segredo que também é a credencial de envio daquele número. Quem quer
 * usar o CRM sem passar por conexão nenhuma — um site que cria card no
 * Kanban, um BI lendo relatórios — não tinha credencial própria, e revogar
 * o acesso de um integrador exigia trocar o token da conexão inteira.
 *
 * ## Só o HASH fica no banco
 *
 * O token aparece UMA vez, na criação, e daí em diante só o SHA-256 dele.
 * Um vazamento do banco (ou um `GET` mal escrito) não entrega credencial
 * nenhuma — a mesma régua de senha. `prefix` guarda os primeiros caracteres
 * só para a tela dizer "crm_a1b2c3…" e a pessoa reconhecer qual é qual.
 *
 * ## A conexão é OPCIONAL, e nula quer dizer "a padrão da empresa"
 *
 * Todo serviço externo deriva a empresa da conexão, e vários precisam dela de
 * verdade (enviar mensagem, criar atendimento). O token amarrado a uma
 * conexão serve à Ritech, que tem duas; sem amarrar, o `tokenAuth` resolve a
 * padrão da empresa. `SET NULL` na conexão apagada: o token continua valendo,
 * pela padrão — revogar acesso é ato explícito, não efeito de apagar um número.
 *
 * `revokedAt` em vez de DELETE: o registro de que aquele token existiu, quem
 * o criou e quando foi usado pela última vez é justamente o que se procura
 * depois de um incidente.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ApiTokens", {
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
      /** Para que serve: "Site", "n8n", "BI do Fábio". */
      name: { type: DataTypes.STRING, allowNull: false },
      /** SHA-256 hex do token. É por ele que o `tokenAuth` procura. */
      tokenHash: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      /** Os primeiros caracteres, só para a tela identificar o token. */
      prefix: { type: DataTypes.STRING(16), allowNull: false },
      whatsappId: {
        type: DataTypes.INTEGER,
        references: { model: "Whatsapps", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      createdBy: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      lastUsedAt: { type: DataTypes.DATE, allowNull: true },
      revokedAt: { type: DataTypes.DATE, allowNull: true },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("ApiTokens", ["companyId"], {
      name: "api_tokens_company"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ApiTokens");
  }
};
