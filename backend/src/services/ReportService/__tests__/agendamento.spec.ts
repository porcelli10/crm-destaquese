/*
 * A taxa de agendamento.
 *
 * O que se trava aqui é a DEFINIÇÃO — os dois sinais e a união deles — e as
 * duas contas que a tela mostra. Medido na produção em 2026-08-20: 91
 * atendimentos têm o campo do agente, 69 estão na coluna "Agendado" e 60 têm
 * os dois. Contar por um sinal só perde 31 ou 9; é essa diferença que estes
 * testes existem para proteger de uma "simplificação" futura.
 */
import {
  AGENDOU_SQL,
  agendamentoCte,
  EH_COLUNA_DE_AGENDAMENTO_TAG,
  EH_COLUNA_DE_FALTA_TAG,
  EH_EVENTO_DE_AGENDAMENTO,
  EH_EVENTO_DE_FALTA,
  INICIO_DA_METRICA,
  NOME_DA_ETIQUETA_DE_AGENDAMENTO,
  NOME_DO_CAMPO_DE_AGENDAMENTO,
  comparacaoEhConfiavel,
  condicaoDeAgendamento,
  taxaDeAgendamento,
  toFiltroDeAgendamento,
  variacaoEmPontos
} from "../agendamento";
import periodoAnterior from "../../../helpers/periodoAnterior";

describe("papel da coluna (09/10/2026)", () => {
  it("papel declarado vence o nome; sem papel, vale o nome; outro papel exclui", () => {
    expect(EH_COLUNA_DE_AGENDAMENTO_TAG("tg")).toBe(`(tg."papel" = 'scheduled' OR (tg."papel" IS NULL AND (lower(btrim(tg."name")) ~ 'agendad' AND lower(btrim(tg."name")) !~ 'n[ãa]o|sem |cancel|desist')))`);
    expect(EH_COLUNA_DE_FALTA_TAG("tg")).toContain(`tg."papel" = 'no_show'`);
  });
  it("evento: lê o papel da coluna de destino pelo toTagId; coluna apagada cai no nome fotografado", () => {
    const sql = EH_EVENTO_DE_AGENDAMENTO("te");
    expect(sql).toContain(`tgev."id" = NULLIF(te."payload"->>'toTagId', '')::int`);
    expect(sql).toContain(`NOT EXISTS (SELECT 1 FROM "Tags" tgev2`);
    expect(sql).toContain(`lower(btrim(te."payload"->>'toTagName')) ~ 'agendad'`);
    // tem OR dentro: SEMPRE entre parênteses, senão o OR escapa do AND de quem chama
    expect(sql.startsWith("(")).toBe(true);
    expect(sql.endsWith(")")).toBe(true);
    expect(EH_EVENTO_DE_FALTA("te").startsWith("(")).toBe(true);
  });
});

describe("AGENDOU_SQL", () => {
  const sql = AGENDOU_SQL("Ticket");

  it("terceiro sinal (09/10/2026): o evento de entrada em 'Agendado' — agendamento manual que já saiu da coluna", () => {
    expect(sql).toContain(`evag."type" = 'column_changed'`);
    // por NOME, como o fechamento: "6 - APROVADO/ AGENDADO" da IBTECH também conta
    expect(sql).toContain(`lower(btrim(evag."payload"->>'toTagName')) ~ 'agendad'`);
    expect(sql).toContain(`!~ 'n[ãa]o|sem |cancel|desist'`);
    expect(agendamentoCte("filtered")).toContain(`OR evag."ticketId" IS NOT NULL) AS "agendou"`);
    // "Não compareceu" NÃO é agendamento (IBTECH usa para quem sumiu)
    expect(sql).not.toContain("compareceu");
    expect(agendamentoCte("filtered")).not.toContain("compareceu");
  });

  it("olha os DOIS sinais, unidos por OR", () => {
    expect(sql).toContain('"TicketCustomFields"');
    expect(sql).toContain('"TicketTags"');
    expect(sql).toMatch(/OR\s+EXISTS/);
  });

  it("usa EXISTS, nunca JOIN", () => {
    // Com JOIN, quem tem campo E etiqueta contaria 2 e o total do cartão
    // passaria do total de atendimentos — o defeito mais visível possível.
    expect(sql).not.toMatch(/\bJOIN "TicketCustomFields"/);
    // 3 sinais no topo; o do evento abre mais EXISTS para ler o papel da coluna pelo toTagId
    expect((sql.match(/\bOR EXISTS/g) || []).length).toBe(2);
  });

  it("compara em minúsculas e sem espaço nas pontas, como a aba Suporte", () => {
    expect(sql).toContain(`lower(btrim(cfag."name")) = '${NOME_DO_CAMPO_DE_AGENDAMENTO}'`);
    expect(sql).toContain(`lower(btrim(tgag."name")) ~ 'agendad'`);
  });

  it("os nomes são os que existem na base, em minúsculas", () => {
    expect(NOME_DA_ETIQUETA_DE_AGENDAMENTO).toBe("agendado");
    expect(NOME_DO_CAMPO_DE_AGENDAMENTO).toBe("data de agendamento");
  });

  it("respeita o alias de quem chama", () => {
    expect(AGENDOU_SQL("f")).toContain('"f"."id"');
  });

  it("não deixa nenhum :nome para o Sequelize interpretar", () => {
    // Duas vezes esta base quebrou no deploy por causa disto, e não aparece
    // no tsc nem em teste com model mockado. Ver a seção de SQL cru no CLAUDE.md.
    expect(sql).not.toMatch(/[^:]:[a-zA-Z_]/);
  });
});

describe("condicaoDeAgendamento", () => {
  it("o filtro usa a MESMA expressão do cartão", () => {
    expect(condicaoDeAgendamento("yes")).toBe(AGENDOU_SQL("Ticket"));
    expect(condicaoDeAgendamento("no")).toBe(`NOT ${AGENDOU_SQL("Ticket")}`);
  });
});

describe("toFiltroDeAgendamento", () => {
  it("aceita só yes/no; lixo vira null (não entra em SQL cru)", () => {
    expect(toFiltroDeAgendamento("yes")).toBe("yes");
    expect(toFiltroDeAgendamento("NO")).toBe("no");
    expect(toFiltroDeAgendamento("' OR 1=1 --")).toBeNull();
    expect(toFiltroDeAgendamento(undefined)).toBeNull();
  });
});

describe("taxaDeAgendamento", () => {
  it("os números reais de agosto", () => {
    expect(taxaDeAgendamento(18, 225)).toBe(8);    // Ótica Ipês
    expect(taxaDeAgendamento(11, 132)).toBe(8.3);  // MacPhone
    expect(taxaDeAgendamento(9, 1285)).toBe(0.7);  // IBTECH
  });

  it("sem atendimento no período é null, nunca 0%", () => {
    // "nenhum agendamento em zero conversas" e "nenhum em 500" são coisas
    // diferentes; 0% no lugar do primeiro afirma um fracasso que não houve.
    expect(taxaDeAgendamento(0, 0)).toBeNull();
    expect(taxaDeAgendamento(0, 500)).toBe(0);
  });
});

describe("variacaoEmPontos", () => {
  it("é em PONTOS percentuais, não variação relativa", () => {
    // De 4% para 8% a relativa diria "+100%", que num número já percentual se
    // lê como se a taxa tivesse virado 100%.
    expect(variacaoEmPontos(8, 4)).toBe(4);
    expect(variacaoEmPontos(4, 8)).toBe(-4);
  });

  it("falta um dos lados = não dá para comparar", () => {
    expect(variacaoEmPontos(8, null)).toBeNull();
    expect(variacaoEmPontos(null, 4)).toBeNull();
  });
});

describe("periodoAnterior", () => {
  it("mês cheio compara com o mês anterior", () => {
    // 31 dias de agosto -> os 31 dias anteriores, que dao julho inteiro.
    expect(periodoAnterior("2026-08-01", "2026-08-31")).toEqual({
      de: "2026-07-01",
      ate: "2026-07-31"
    });
  });

  it("10 dias comparam com os 10 dias anteriores, não com um mês", () => {
    expect(periodoAnterior("2026-08-11", "2026-08-20")).toEqual({
      de: "2026-08-01",
      ate: "2026-08-10"
    });
  });

  it("um dia compara com o dia anterior", () => {
    expect(periodoAnterior("2026-08-20", "2026-08-20")).toEqual({
      de: "2026-08-19",
      ate: "2026-08-19"
    });
  });

  it("atravessa a virada do ano sem torcer a data", () => {
    expect(periodoAnterior("2026-01-01", "2026-01-31")).toEqual({
      de: "2025-12-01",
      ate: "2025-12-31"
    });
  });
});

describe("INICIO_DA_METRICA", () => {
  it("é a data em que os dois sinais passaram a existir na base", () => {
    // Campo: 2026-07-21. Etiqueta: 2026-07-23. Junho tem zero. Sem esta data
    // colada ao gráfico, julho→agosto se lê como explosão de agendamentos.
    expect(INICIO_DA_METRICA).toBe("2026-07-21");
  });
});

describe("comparacaoEhConfiavel", () => {
  it("período anterior anterior à coleta = não compara", () => {
    // O caso real do dia do deploy: agosto compara com julho, e julho tem 10
    // dias de coleta contra 31 de agosto. O cartão mostrava "-4,1 p.p.", que se
    // lê como queda e é só o mês anterior pela metade.
    expect(comparacaoEhConfiavel("2026-07-01")).toBe(false);
    expect(comparacaoEhConfiavel("2026-07-20")).toBe(false);
  });

  it("a partir do dia em que a coleta começou, compara", () => {
    expect(comparacaoEhConfiavel(INICIO_DA_METRICA)).toBe(true);
    expect(comparacaoEhConfiavel("2026-08-01")).toBe(true);
  });

  it("data vazia não é confiável", () => {
    expect(comparacaoEhConfiavel("")).toBe(false);
  });
});
