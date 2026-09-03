import { QueryInterface, DataTypes } from "sequelize";

// A espera entre "Avaliar no Google" e a pergunta "Você conseguiu nos avaliar?".
//
// Antes o toque no botão liberava o cadastro na hora, e a loja viu gente abrir
// a aba do Google, fechar e girar. Não dá para VERIFICAR a avaliação (o Google
// não devolve nada), então a trava é de tempo: quem volta antes do prazo
// continua vendo "volte quando terminar". É por campanha e ajustável porque
// cada balcão tem um ritmo — 30 s nasce como padrão e 0 desliga a espera.

module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Roulettes", "googleReviewWaitSeconds", {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 30
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("Roulettes", "googleReviewWaitSeconds");
  }
};
