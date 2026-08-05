import { QueryInterface, DataTypes } from "sequelize";

// Permissões que o token da Meta realmente carrega, como a própria Meta
// responde no `debug_token`.
//
// Guardamos porque a diferença entre "conectado" e "consegue enviar conversão"
// é invisível: um token sem `whatsapp_business_manage_events` conecta, lista
// contas e parece certo — e só falha semanas depois, no primeiro fechamento,
// longe de quem autorizou. Com os escopos no banco, a tela diz na hora.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("MetaCredentials", "scopes", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("MetaCredentials", "scopes");
  }
};
