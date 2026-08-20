import { QueryInterface, DataTypes } from "sequelize";

/**
 * Duas colunas que a escrita na agenda exige.
 *
 * `scopes` — o que a conta REALMENTE concedeu. Sem guardar isso, a única forma
 * de descobrir que uma conexão é somente-leitura seria tentar marcar o
 * compromisso e levar 403 da Google — longe de quem clicou e sem dizer que a
 * saída é reconectar. As 6 empresas conectadas até hoje caem exatamente nesse
 * caso: token já emitido não ganha escopo novo.
 *
 * Nasce NULA de propósito, e nulo conta como leitura. Preencher "readonly" no
 * backfill seria escrever um palpite; a primeira renovação do token traz o
 * valor de verdade, porque o Google devolve o `scope` também no refresh.
 *
 * `calendarTimeZone` — o fuso da agenda escolhida, que é o que decide a que
 * horas o compromisso cai. Ele NÃO é o mesmo para todo mundo: medido nesta
 * conta em 2026-08-20, 83 agendas em America/Sao_Paulo, 2 em America/Cuiaba, 1
 * em America/Campo_Grande e 1 em America/Boa_Vista — as três últimas UTC-4.
 * Cravar -03:00 marcaria uma hora fora nesses clientes, sem erro em log nenhum.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("GoogleCredentials", "scopes", {
      type: DataTypes.TEXT,
      allowNull: true
    });

    await queryInterface.addColumn("GoogleCredentials", "calendarTimeZone", {
      type: DataTypes.STRING,
      allowNull: true
    });
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.removeColumn("GoogleCredentials", "calendarTimeZone");
    await queryInterface.removeColumn("GoogleCredentials", "scopes");
  }
};
