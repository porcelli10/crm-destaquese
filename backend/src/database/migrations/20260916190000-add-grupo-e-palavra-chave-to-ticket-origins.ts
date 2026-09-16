import { QueryInterface, DataTypes } from "sequelize";

// O grupo de anúncios e a palavra-chave do clique do Google.
//
// O clique registrado pela landing já trazia `utm_content` (o grupo) e
// `utm_term` (a palavra-chave) desde agosto — e os dois eram DESCARTADOS na
// hora de virar origem: só a campanha e o `gclid` eram copiados.
//
// Deixou de servir em 2026-09-16, quando a agência da Maxtec/Protec passou a
// trabalhar por marca: a campanha "Importadas A" tem oito grupos (Miele,
// Sub-Zero, Wolf…) que chegam com a MESMA frase no WhatsApp. Sem o grupo
// gravado, "Protec › Importadas A › Miele" não existe em lugar nenhum.
//
// Fotografia, como as colunas vizinhas: é o que o clique dizia no dia em que
// a mensagem chegou. Nulas em toda origem reconhecida só pela frase.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("TicketOrigins", "grupo", {
      type: DataTypes.TEXT,
      allowNull: true
    });
    await queryInterface.addColumn("TicketOrigins", "palavraChave", {
      type: DataTypes.TEXT,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("TicketOrigins", "palavraChave");
    await queryInterface.removeColumn("TicketOrigins", "grupo");
  }
};
