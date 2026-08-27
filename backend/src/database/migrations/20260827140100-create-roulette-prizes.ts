import { QueryInterface, DataTypes } from "sequelize";

// As fatias da roleta.
//
// O SORTEIO É PONDERADO, e o peso é o que separa "10% de desconto" (que pode
// sair sempre) de "um fone de ouvido" (que sai uma vez a cada duzentas). Uma
// roleta de fatias iguais é matematicamente uma promessa de prejuízo: quem
// desenha o cartaz pensa em seis prêmios, e sem peso cada um sai 16,7% das
// vezes, o caro incluído.
//
// O `weight` é um inteiro relativo, não uma porcentagem. Porcentagem obriga a
// somar 100 na tela — mexer numa fatia obrigaria a mexer em todas —, e a soma
// que não fecha vira um estado inválido que alguém salva sem perceber.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.createTable("RoulettePrizes", {
      id: {
        type: DataTypes.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false
      },
      // CASCADE: fatia de roleta apagada não descreve mais nada. O histórico
      // de quem GANHOU aquilo não mora aqui — mora em `RouletteSpins`, que
      // guarda o nome do prêmio copiado.
      rouletteId: {
        type: DataTypes.INTEGER,
        references: { model: "Roulettes", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
        allowNull: false
      },
      label: { type: DataTypes.STRING, allowNull: false },

      // Peso relativo. Zero é legítimo e quer dizer "está no cartaz, mas não
      // sai" — serve para acabar com um brinde sem tirá-lo do desenho no meio
      // da campanha.
      weight: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 1 },

      color: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: "#682EE3"
      },

      // Quantos existem. NULO = ilimitado (o caso do desconto), e é diferente
      // de zero, que é "acabou". Sem essa distinção, uma fatia recém-criada
      // nasceria esgotada.
      stock: { type: DataTypes.INTEGER, allowNull: true },
      stockUsed: {
        type: DataTypes.INTEGER,
        allowNull: false,
        defaultValue: 0
      },

      // "Não foi dessa vez."
      //
      // Toda roleta real tem essa fatia, e ela NÃO é um prêmio de rótulo
      // triste: ela não gera cupom, não desconta estoque e não vira card com
      // promessa nenhuma. Tratá-la como prêmio faria a loja receber gente no
      // balcão pedindo para resgatar o nada.
      isLose: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: false
      },

      position: { type: DataTypes.INTEGER, allowNull: false, defaultValue: 0 },
      active: {
        type: DataTypes.BOOLEAN,
        allowNull: false,
        defaultValue: true
      },

      createdAt: { type: DataTypes.DATE, allowNull: false },
      updatedAt: { type: DataTypes.DATE, allowNull: false }
    });

    await queryInterface.addIndex("RoulettePrizes", ["rouletteId"]);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.dropTable("RoulettePrizes");
  }
};
