import { QueryInterface, DataTypes } from "sequelize";

// Cada giro. É o lead, o cupom e o comprovante — as três coisas na mesma linha.
//
// O QUE ESTA TABELA PROTEGE É DINHEIRO. Ela responde "esta pessoa já girou?",
// "este código é válido?" e "este cupom já foi usado?" — e as três perguntas
// são feitas por alguém com um brinde na mão.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("RouletteSpins", {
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
      // SET NULL, nunca CASCADE: apagar a campanha não pode apagar o cupom que
      // um cliente tem no bolso, nem o lead que já entrou no funil.
      rouletteId: {
        type: DataTypes.INTEGER,
        references: { model: "Roulettes", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      prizeId: {
        type: DataTypes.INTEGER,
        references: { model: "RoulettePrizes", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      // FOTOGRAFIA do que foi ganho, copiada no instante do giro.
      //
      // Mesma razão de `Tickets.closeReason` e de `TicketOrigins`: renomear a
      // fatia de "Brinde" para "Chaveiro" amanhã não pode reescrever o que o
      // cliente ganhou ontem. O vínculo (`prizeId`) é para agrupar; o texto é
      // para o comprovante.
      prizeLabel: { type: DataTypes.STRING, allowNull: false },

      // O contato e o card no funil. SET NULL porque o giro continua sendo um
      // comprovante válido mesmo depois de alguém apagar o contato.
      contactId: {
        type: DataTypes.INTEGER,
        references: { model: "Contacts", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },
      ticketId: {
        type: DataTypes.INTEGER,
        references: { model: "Tickets", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      // O que a pessoa digitou, como digitou. Não é redundância com o contato:
      // o `CreateOrUpdateContactService` NÃO sobrescreve nome posto por
      // atendente, então o contato pode continuar se chamando "Cliente 5511" e
      // o nome do formulário se perderia. Aqui ele fica exatamente como veio.
      name: { type: DataTypes.STRING, allowNull: false },
      // Já normalizado (DDI, 9º dígito) — é por ele que a trava de repetição
      // pergunta, e comparar grafias diferentes deixaria a mesma pessoa girar
      // duas vezes.
      phone: { type: DataTypes.STRING, allowNull: false },
      email: { type: DataTypes.STRING, allowNull: true },

      // NULO quando a fatia é "não foi dessa vez": não há o que resgatar, e um
      // código ali faria o cliente aparecer no balcão para trocar o nada.
      couponCode: { type: DataTypes.STRING, allowNull: true },

      // `pendente` | `resgatado` | `expirado`
      status: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "pendente"
      },
      expiresAt: { type: DataTypes.DATE, allowNull: true },
      redeemedAt: { type: DataTypes.DATE, allowNull: true },
      // Quem entregou o brinde. SET NULL: o atendente sai da empresa, o
      // comprovante fica.
      redeemedByUserId: {
        type: DataTypes.INTEGER,
        references: { model: "Users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "SET NULL",
        allowNull: true
      },

      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    // O CÓDIGO É ÚNICO NO SISTEMA, e essa é a trava final contra dois cupons
    // iguais. O gerador já evita colisão sorteando de um alfabeto grande, mas
    // gerador é probabilidade e índice é garantia — e o preço de errar aqui é
    // um brinde entregue duas vezes.
    //
    // PARCIAL, porque a fatia "não foi dessa vez" grava NULO: sem o `WHERE`,
    // dois azarados na mesma loja colidiriam... não em Postgres, onde NULL
    // nunca é igual a NULL — mas o índice parcial diz a intenção e não paga
    // por linhas que nunca serão consultadas por código.
    await queryInterface.sequelize.query(
      `CREATE UNIQUE INDEX "roulette_spins_coupon_code_unique"
         ON "RouletteSpins" ("couponCode")
       WHERE "couponCode" IS NOT NULL`
    );

    // A pergunta "esta pessoa já girou nesta campanha?", feita a cada giro.
    await queryInterface.addIndex("RouletteSpins", ["rouletteId", "phone"]);
    await queryInterface.addIndex("RouletteSpins", ["companyId", "createdAt"]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("RouletteSpins");
  }
};
