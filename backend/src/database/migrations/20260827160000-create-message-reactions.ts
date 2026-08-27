import { QueryInterface, DataTypes } from "sequelize";

// A reação fica COLADA na mensagem, como no WhatsApp — não é mensagem nova.
//
// Até aqui ela virava um balão solto no meio da conversa ("Reagiu com 👍"),
// desconectado da mensagem a que se referia. Medido em 2026-08-27: **504
// dessas linhas em 17 empresas** desde 20/08, e **71 cards da lista de
// atendimentos** mostrando "Reagiu com 👍" como prévia da conversa — porque
// uma reação virava `Tickets.lastMessage` como qualquer mensagem.
//
// UMA REAÇÃO POR LADO, POR MENSAGEM. É a regra do próprio WhatsApp numa
// conversa de duas pessoas: cada um reage uma vez, e reagir de novo TROCA o
// emoji. O índice único `(messageId, fromMe)` é essa regra escrita no banco,
// e é ele que faz a segunda reação virar troca em vez de empilhar.
//
// Grupo teria vários reagentes e não caberia neste índice — mas grupo **não
// existe na Cloud API** (é limite da Coexistência, já documentado), e não há
// conexão Baileys nesta operação. Quando houver, a chave passa a ser o
// participante; hoje ela seria uma coluna sempre nula.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("MessageReactions", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      // CASCADE: reação a uma mensagem apagada não descreve mais nada, e
      // deixá-la órfã encheria a tabela de linhas que nenhuma tela lê.
      messageId: {
        type: DataTypes.STRING,
        references: { model: "Messages", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // O emoji, como veio. Não é normalizado nem validado: quem decide o que
      // é um emoji válido é o WhatsApp, e uma segunda régua aqui recusaria
      // reação legítima (as bandeiras e os tons de pele são vários pontos de
      // código juntos).
      emoji: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // Quem reagiu: a loja (eco do celular) ou o cliente. As duas direções
      // acontecem — medido: 106 nossas e 398 do cliente nas 504 linhas antigas.
      fromMe: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addConstraint(
      "MessageReactions",
      ["messageId", "fromMe"],
      {
        type: "unique",
        name: "message_reactions_message_id_from_me_unique"
      }
    );

    // A pergunta que a conversa faz a cada página: "quais destas 20 mensagens
    // têm reação?".
    await queryInterface.addIndex("MessageReactions", ["messageId"]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("MessageReactions");
  }
};
