/*
 * Espera na coluna Suporte.
 *
 * O que se trava aqui são as três decisões que separam um número útil de um
 * número que mente, todas medidas na produção em 2026-08-20 sobre os 970 cards
 * que estavam na coluna:
 *
 *   | situação | cards | com resposta humana |
 *   | closed   |  567  | 100                 |
 *   | open     |  328  | 266                 |
 *   | pending  |   75  |   2                 |
 *
 * 1. Atendimento FECHADO não está esperando (567 cards) — sem essa condição
 *    eles dominariam o número.
 * 2. Resposta anterior à entrada na coluna não conta: o lead foi para o
 *    Suporte justamente porque precisava de gente.
 * 3. Só resposta HUMANA (user/phone). A IA responder não tira ninguém da fila.
 */
import {
  ENTRADA_NO_SUPORTE,
  INICIO_DA_ESPERA,
  PARADO_NO_SUPORTE,
  PRIMEIRA_RESPOSTA_HUMANA,
  condicaoDeEspera,
  esperaCte,
  esperaSelect,
  toFiltroDeEspera
} from "../esperaNoSuporte";
import { NOME_DA_ETIQUETA_DE_SUPORTE } from "../../../helpers/etiquetaDeSuporte";

describe("a etiqueta é a MESMA do resto do sistema", () => {
  it("usa a constante compartilhada, não uma cópia", () => {
    // Com duas réguas, a aba Suporte mostraria um ticket que este relatório não
    // conta — e ninguém entenderia por quê.
    expect(NOME_DA_ETIQUETA_DE_SUPORTE).toBe("suporte");
    expect(ENTRADA_NO_SUPORTE()).toContain(
      `lower(btrim(tgs."name")) = '${NOME_DA_ETIQUETA_DE_SUPORTE}'`
    );
  });

  it("o helper não arrasta o Sequelize junto", () => {
    // Ele saiu de RemoverEtiquetaDeSuporteService (que importa os models) pelo
    // mesmo motivo que numeroBrasileiro saiu de FindContactByNumber.
    const mod = require.resolve("../../../helpers/etiquetaDeSuporte");
    const fonte = require("fs").readFileSync(mod.replace(/\.js$/, ".ts"), "utf8");
    expect(fonte).not.toContain("models/");
    expect(fonte).not.toContain("sequelize");
  });
});

describe("PRIMEIRA_RESPOSTA_HUMANA", () => {
  const sql = PRIMEIRA_RESPOSTA_HUMANA("Ticket");

  it("só conta resposta de gente — não a da IA nem a automática", () => {
    expect(sql).toContain(`msup."origin" IN ('user', 'phone')`);
    expect(sql).not.toContain("'ai'");
    expect(sql).not.toContain("'system'");
  });

  it("só conta o que veio DEPOIS de entrar na coluna", () => {
    expect(sql).toContain(`msup."createdAt" >= `);
    expect(sql).toContain('"TicketTags"');
  });

  /*
   * O oposto do resto do relatório, e de propósito.
   *
   * O `GUARDA_DE_ENVIO` descarta `importedHistory` porque LÁ a âncora é a
   * abertura do ticket. Aqui a âncora é a entrada na coluna Suporte, e
   * mensagem datada depois do handoff é resposta depois do handoff — tenha ela
   * chegado por webhook ou por importação.
   *
   * Medido em 2026-08-20: com o filtro, a IBTECH mostrava 18 parados e a
   * operação via 6. Os 12 excedentes tinham resposta assinada por atendente,
   * invisível só porque veio da importação do CRM antigo.
   */
  it("CONTA a mensagem importada — o >= entrada já faz o trabalho", () => {
    expect(sql).not.toContain("importedHistory");
  });
});

describe("PARADO_NO_SUPORTE", () => {
  const sql = PARADO_NO_SUPORTE("Ticket");

  it("atendimento FECHADO não está esperando", () => {
    // 567 dos 970 cards na coluna estão fechados. Sem isto, o cartão diria que
    // a operação tem centenas de leads parados quando ninguém está esperando.
    expect(sql).toContain(`"Ticket"."status" <> 'closed'`);
  });

  it("exige ter passado pela coluna e ausência de resposta", () => {
    // O vínculo com a coluna é perguntado por subconsulta SOLTA (resolvida
    // uma vez), e não mais por data de entrada amarrada a cada ticket.
    expect(sql).toContain('"id" IN (');
    expect(sql).toContain('FROM "TicketTags" ttp');
    expect(sql).toContain("IS NULL");
  });
});

describe("esperaCte", () => {
  const cte = esperaCte("filtered");

  it("acha a entrada por JOIN, não por subconsulta por ticket", () => {
    // Correlacionada, a consulta levava 5,0 s na IBTECH; com o JOIN, 0,48 s.
    expect(cte).toContain('JOIN "TicketTags" tts');
    expect(cte).toContain("GROUP BY 1, 2, 3");
  });

  it("o INNER JOIN já descarta quem nunca passou pela coluna", () => {
    // É o que leva o passo seguinte — o único que toca em Messages — de 1.287
    // tickets para 34.
    expect(cte).not.toContain("LEFT JOIN \"TicketTags\"");
  });

  it("respeita os nomes das DUAS CTEs de quem chama", () => {
    const sql = esperaCte("recorte", "fila");

    // A base é a fila do AGORA (sem corte de datas)...
    expect(sql).toContain("FROM fila f");
    // ...e o recorte do período entra só para marcar `no_periodo`.
    expect(sql).toContain("LEFT JOIN recorte p");
  });

  /*
   * A separação que o cartão inteiro depende: "quem está parado" ignora o
   * período, "quem foi respondido" não. Antes de 2026-08-25 os dois nasciam
   * do recorte com datas, e um card parado desde julho sumia ao olhar agosto
   * — a RaphaTech tinha 18 parados e o relatório mostrava 16.
   */
  it("os PARADOS não filtram por período; os respondidos sim", () => {
    const sql = esperaSelect();

    const parados = sql.slice(sql.indexOf('AS "supportWaiting"'));
    expect(parados).not.toContain("no_periodo");

    const respondidos = sql.slice(0, sql.indexOf('AS "supportWaiting"'));
    expect(respondidos).toContain('w."no_periodo"');
  });

  it("não deixa nenhum :nome para o Sequelize interpretar", () => {
    // Duas vezes esta base quebrou no deploy por causa disto.
    expect(cte).not.toMatch(/[^:]:[a-zA-Z_]/);
    expect(esperaSelect()).not.toMatch(/[^:]:[a-zA-Z_]/);
  });
});

describe("esperaSelect", () => {
  const sql = esperaSelect();

  it("é MEDIANA, nunca média", () => {
    // Na IBTECH a mediana é 127 min e a média 3.749 min (62h): um punhado de
    // casos de dias leva a média para o espaço.
    expect(sql).toContain("percentile_cont(0.5)");
    expect(sql).not.toContain("avg(");
  });

  it("a espera atendida sai em minutos e a fila parada em horas", () => {
    expect(sql).toContain("/ 60)");
    expect(sql).toContain("/ 3600)");
  });

  it("traz a amostra junto da mediana", () => {
    // Uma mediana sobre 2 casos e uma sobre 254 não valem a mesma coisa.
    expect(sql).toContain('AS "supportWaitSample"');
  });

  it("os três números da fila parada excluem os fechados", () => {
    const paradas = sql.split('AS "supportWaiting"');
    expect((sql.match(/w\."status" <> 'closed'/g) || []).length).toBe(3);
    expect(paradas.length).toBeGreaterThan(1);
  });
});

describe("toFiltroDeEspera", () => {
  it("aceita só 'waiting'; lixo vira null (não entra em SQL cru)", () => {
    expect(toFiltroDeEspera("waiting")).toBe("waiting");
    expect(toFiltroDeEspera("WAITING")).toBe("waiting");
    expect(toFiltroDeEspera("'; DROP TABLE \"Tickets\"; --")).toBeNull();
    expect(toFiltroDeEspera(undefined)).toBeNull();
  });

  it("o filtro usa a MESMA expressão do cartão", () => {
    expect(condicaoDeEspera("waiting")).toBe(PARADO_NO_SUPORTE("Ticket"));
  });
});

describe("INICIO_DA_ESPERA", () => {
  it("é quando a coluna passou a ser carimbada", () => {
    expect(INICIO_DA_ESPERA).toBe("2026-07-22");
  });
});
