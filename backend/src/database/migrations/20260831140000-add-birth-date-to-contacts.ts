import { QueryInterface, DataTypes } from "sequelize";

/**
 * A data de nascimento do contato, e o carimbo da última felicitação.
 *
 * ## Não havia onde guardar isto
 *
 * Conferido em 2026-08-31: nenhuma coluna, nenhum campo de ficha e nenhum
 * campo personalizado em toda a base fala de aniversário — os
 * `ContactCustomFields` existentes são sete linhas sobre peça de celular. O
 * recurso começa pelo dado porque sem ele o job roda e não faz nada.
 *
 * ## `DATEONLY`, e o ANO é opcional na prática
 *
 * O que o job precisa é dia e mês. O ano vem junto porque a coluna é uma data
 * e porque a idade é informação que a loja às vezes quer — mas nada aqui
 * depende dele, e quem não souber o ano pode gravar qualquer um sem quebrar a
 * felicitação.
 *
 * `DATEONLY` e nunca `DATE`: com hora, o container em UTC e a loja em UTC-3
 * fariam um aniversário de 1º de maio virar 30 de abril na hora de comparar —
 * a mesma armadilha que o `periodoDoRelatorio` e o `mensagemDeCobranca` já
 * documentam, e que aqui produziria a mensagem um dia cedo, todo ano.
 *
 * ## O carimbo é o que impede a mensagem repetida
 *
 * `lastBirthdayGreetingAt` guarda quando a última felicitação SAIU. O job roda
 * uma vez por dia, mas roda para todas as empresas e pode ser executado à mão;
 * sem o carimbo, duas rodadas no mesmo dia mandariam dois "feliz aniversário"
 * para a mesma pessoa. A comparação é pelo ANO — ver `jaFelicitouEsteAno`.
 *
 * Ele fica no CONTATO e não numa tabela de disparos porque a pergunta é
 * "esta pessoa já foi felicitada este ano?", uma por contato e por ano. Uma
 * tabela daria histórico que ninguém pediu, com uma linha por contato por ano
 * — 96 mil linhas por ano só para responder um booleano.
 */
module.exports = {
  up: async (queryInterface: QueryInterface) => {
    await queryInterface.addColumn("Contacts", "birthDate", {
      type: DataTypes.DATEONLY,
      allowNull: true
    });

    await queryInterface.addColumn("Contacts", "lastBirthdayGreetingAt", {
      type: DataTypes.DATE,
      allowNull: true
    });

    /*
     * O job procura por dia e mês, não por data inteira — então um índice na
     * coluna crua não serviria para nada. O índice é sobre a EXPRESSÃO que a
     * consulta usa.
     *
     * Sem ele, achar os aniversariantes do dia é uma varredura das 95.987
     * linhas de `Contacts`, todo dia, para todas as empresas.
     */
    await queryInterface.sequelize.query(`
      CREATE INDEX "contacts_birthday_day_month"
        ON "Contacts" (
          "companyId",
          EXTRACT(MONTH FROM "birthDate"),
          EXTRACT(DAY FROM "birthDate")
        )
        WHERE "birthDate" IS NOT NULL;
    `);
  },

  down: async (queryInterface: QueryInterface) => {
    await queryInterface.sequelize.query(
      `DROP INDEX IF EXISTS "contacts_birthday_day_month";`
    );
    await queryInterface.removeColumn("Contacts", "lastBirthdayGreetingAt");
    await queryInterface.removeColumn("Contacts", "birthDate");
  }
};
