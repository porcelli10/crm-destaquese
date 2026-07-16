import { QueryInterface, DataTypes } from "sequelize";

// Adiciona suporte ao canal uazapi (uazapiGO — WhatsApp via QR Code) na tabela
// Whatsapps. Usado quando channel === "uazapi".
// O servidor e o admintoken são globais (env UAZAPI_URL / UAZAPI_ADMIN_TOKEN);
// cada conexão cria sua própria instância no uazapi e guarda o token dela aqui.
//   - uazapiToken:      token da instância (usado no header "token" da API)
//   - uazapiInstanceId: id da instância no uazapi (para diagnóstico/limpeza)

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await Promise.all([
      queryInterface.addColumn("Whatsapps", "uazapiToken", {
        type: DataTypes.TEXT,
        allowNull: true
      }),
      queryInterface.addColumn("Whatsapps", "uazapiInstanceId", {
        type: DataTypes.STRING,
        allowNull: true
      })
    ]);
  },

  down: async (queryInterface: QueryInterface) => {
    await Promise.all([
      queryInterface.removeColumn("Whatsapps", "uazapiToken"),
      queryInterface.removeColumn("Whatsapps", "uazapiInstanceId")
    ]);
  }
};
