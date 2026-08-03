import { QueryInterface, DataTypes } from "sequelize";

// Conexão com a agenda do Google, por empresa (somente leitura).
//
// UMA conta por empresa, não por atendente. A agenda que interessa aqui é a do
// negócio ("quais compromissos a operação tem hoje"), e conta por atendente
// multiplicaria por N o trabalho de renovar token sem responder essa pergunta.
// O índice único em companyId é o que garante isso.
//
// Guardamos o refresh token, não o de acesso: o de acesso vence em 1h e é
// descartável. Quem tem o refresh consegue ler a agenda do cliente — ele NUNCA
// sai por API, mesmo para admin (ver GoogleCalendarService.semSegredo).

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("GoogleCredentials", {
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
      // Qual conta do Google autorizou. É o que a tela mostra para o admin
      // conferir que conectou a agenda certa.
      googleEmail: {
        type: DataTypes.STRING,
        allowNull: true
      },
      refreshToken: {
        type: DataTypes.TEXT,
        allowNull: false
      },
      // Cache do token de acesso: vale ~1h. Guardar evita uma ida ao Google a
      // cada troca de mês no calendário.
      accessToken: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      expiresAt: {
        type: DataTypes.DATE,
        allowNull: true
      },
      // "primary" é a agenda principal da conta. Coluna já existe para o dia em
      // que o cliente quiser escolher outra, sem precisar de migration.
      calendarId: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "primary"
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

    await queryInterface.addIndex("GoogleCredentials", ["companyId"], {
      unique: true,
      name: "google_credentials_company_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("GoogleCredentials");
  }
};
