import { QueryInterface, DataTypes } from "sequelize";

// A ficha do cliente — a "segunda memória", compartilhada com o agente de IA.
//
// O agente já guardava memória sobre cada lead, mas num campo de TEXTO LIVRE
// que ele REESCREVE INTEIRO a cada classificação (`observacoes`, no Supabase).
// Editar aquele texto pelo CRM não resolveria nada: a próxima mensagem do
// cliente apagaria ou parafrasearia o que a pessoa digitou, em silêncio. Não
// existe como proteger um pedaço de um texto que um modelo reescreve.
//
// Daí campos com DONO. Cada linha diz quem mandou nela:
//   pinned = false → o agente preencheu, e pode reescrever
//   pinned = true  → uma pessoa digitou no CRM, e o agente NUNCA toca
//
// A trava não é uma instrução no prompt (que o modelo pode desobedecer) nem um
// `if` que alguém esquece: no Supabase a escrita do agente é um
// `update ... where travado = false`, e linha travada simplesmente não é
// afetada. Mesma trava condicional do `SmsBalanceService.debitar` e do
// `MoveStockService`.
//
// NÃO reusa `ContactCustomFields` (o "extraInfo" do contato) de propósito: o
// `UpdateContactService` faz reconciliação destrutiva — o que não vier no array
// enviado pela tela é `destroy`. Qualquer pessoa salvando o cadastro do contato
// apagaria a ficha inteira, calada. Aquela tabela também não tem `companyId`,
// não tem dono por linha e o `value` é `varchar`.
//
// No CONTATO e não no ticket: a memória do agente é por TELEFONE. Presa ao
// atendimento, a ficha sumiria no atendimento seguinte do mesmo cliente.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("ContactAgentFields", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      // Redundante com o contato, e de propósito: a rota externa do agente
      // acha o contato pelo NÚMERO, e sem o companyId na própria linha toda
      // leitura dependeria de um join para provar de quem é a ficha.
      companyId: {
        type: DataTypes.INTEGER,
        references: { model: "Companies", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false
      },
      // TEXT e não `varchar(n)`: endereço com complemento e "interesse" escrito
      // por um modelo passam de 255 sem esforço, e um teto novo só adiaria a
      // quebra da `Contacts.profilePicUrl` (527 caracteres num varchar(255),
      // que derrubava o webhook inteiro e perdia a mensagem do cliente).
      value: {
        type: DataTypes.TEXT,
        allowNull: true
      },
      // A trava. Nasce false: campo que o agente descobriu sozinho continua
      // sendo dele até alguém confirmar.
      pinned: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },
      // Quem fixou. `SET NULL` porque a ficha continua valendo depois de o
      // usuário ser removido — o valor é do CLIENTE, não de quem digitou.
      pinnedByUserId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      pinnedAt: {
        type: DataTypes.DATE,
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

    // A trava final contra duplicata. O agente e a tela podem gravar o mesmo
    // campo no mesmo instante (o cliente responde enquanto o atendente digita),
    // e as duas passariam por uma comparação em memória. Com o índice, o upsert
    // resolve sozinho e o contato nunca fica com dois "Endereço".
    await queryInterface.addIndex("ContactAgentFields", ["contactId", "name"], {
      unique: true,
      name: "contact_agent_fields_contact_name_unique"
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("ContactAgentFields");
  }
};
