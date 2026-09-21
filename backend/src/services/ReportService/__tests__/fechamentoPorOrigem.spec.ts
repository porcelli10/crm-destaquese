import {
  MAX_CAMPANHAS_NO_FILTRO,
  PLATAFORMA_SQL,
  RESULTADO_SQL,
  ROTULO_SQL,
  condicaoDeCampanha,
  condicaoDeResultado,
  fechamentoSelect,
  literalDeTexto,
  origemCte,
  origemPorTicketSql,
  toCampanhas,
  toFiltroDeResultado,
  resumirCampanhas,
  resumirFechamento,
  resumirFechamentoTotal,
  resumirMotivosPorOrigem
} from "../fechamentoPorOrigem";

/*
 * O SQL é conferido como STRING, pelo mesmo motivo do
 * `TicketsReportService.sql.spec.ts` e do `SqlDosMarcadores.spec.ts`: as duas
 * quebras que este projeto já levou em consulta crua não aparecem no `tsc`, nem
 * em teste com model mockado, nem rodando a consulta no `psql`.
 */
describe("a CTE de origem", () => {
  const sql = origemCte("filtered");

  it("só olha quem veio de origem conhecida", () => {
    // Sem este filtro, quem chegou digitando o número entraria no denominador
    // e afundaria toda taxa de anúncio.
    expect(sql).toContain(`WHERE r."id" IS NOT NULL OR o."id" IS NOT NULL`);
  });

  it("dá precedência à Meta quando há referral E marcador", () => {
    expect(sql).toContain(`CASE WHEN r."id" IS NOT NULL THEN 'meta'`);
  });

  /*
   * "Ninguém preencheu o motivo" e "o motivo não é oportunidade de venda" são
   * coisas diferentes: a primeira é cobertura (662 dos 863 fechados da Meta em
   * 2026-08-28) e a segunda sai do denominador. Colapsá-las esconderia que a
   * taxa descreve um quinto dos atendimentos.
   */
  it("deixa o resultado NULO quando não há motivo, em vez de neutro", () => {
    expect(sql).toContain(
      `WHEN f."closeReasonId" IS NULL AND f."closeReason" IS NULL`
    );
    expect(sql).toContain("THEN NULL");
  });

  it("cai em neutro quando há motivo sem classificação", () => {
    expect(sql).toContain(`coalesce(cr."outcome", 'neutro')`);
  });

  /*
   * `chr(10)` e não um escape de barra invertida. `'\\s+'` com uma barra só
   * dentro de template literal vira `'s+'` — o JavaScript descarta o escape que
   * não conhece, e o defeito NÃO falha: passa a casar a letra s.
   */
  it("não carrega escape de barra invertida", () => {
    expect(sql).toContain("chr(10)");
    expect(sql).not.toContain("\\n");
    expect(sql).not.toContain("\\s");
  });

  it("aceita a tabela base por parâmetro", () => {
    expect(origemCte("outra")).toContain("FROM outra f");
  });
});

describe("os agregados do cruzamento", () => {
  const sql = fechamentoSelect(9);

  it("exclui o neutro do denominador da taxa", () => {
    // É a razão de existir um terceiro valor. "Pós-venda / Garantia" nunca foi
    // oportunidade de venda; contá-lo como perda afundaria a taxa de uma
    // campanha que está indo bem.
    expect(sql).toContain(`FILTER (WHERE resultado IN ('ganho','perda'))`);
    expect(sql).not.toContain(`FILTER (WHERE resultado <> 'ganho')`);
  });

  it("conta a cobertura à parte da classificação", () => {
    expect(sql).toContain(`FILTER (WHERE resultado IS NOT NULL)`);
  });

  it("traz os cinco agregados que a tela consome", () => {
    expect(sql).toContain(`AS "originOutcome"`);
    expect(sql).toContain(`AS "originCloseReason"`);
    expect(sql).toContain(`AS "campaignOutcome"`);
    expect(sql).toContain(`AS "originOutcomeTotal"`);
    expect(sql).toContain(`AS "motivosClassificados"`);
  });

  /*
   * Sem este número a tela mostraria 0% para quem só não classificou os motivos
   * ainda — e 0% se lê como fracasso, não como configuração pendente. Ele conta
   * o CADASTRO, então não pode sair da CTE.
   */
  it("conta os motivos classificados da empresa, escapando o id", () => {
    expect(fechamentoSelect(9)).toContain(`"companyId" = 9`);
    expect(fechamentoSelect("7; DROP TABLE" as any)).toContain(
      `"companyId" = NaN`
    );
  });

  it("agrupa o motivo pelo VÍNCULO e rotula pelo nome atual", () => {
    // Agrupar pelo texto racharia a barra a cada renomeação.
    expect(sql).toContain(`"closeReasonId" AS id`);
  });

  it("não deixa parâmetro nomeado sem valor", () => {
    // `[[:space:]]` e qualquer `:nome` viram replacement do Sequelize e matam a
    // chamada com "Named parameter has no value" — sem aparecer no psql.
    const suspeitos = sql.match(/(?<!:):[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
    expect(suspeitos).toEqual([]);
  });
});

describe("resumirFechamento", () => {
  const linhas = [
    {
      plataforma: "meta",
      leads: "538",
      fechados: "449",
      comMotivo: "201",
      classificados: "183",
      ganhos: "31",
      perdas: "152",
      neutros: "18"
    }
  ];

  it("traduz e calcula a taxa sobre os classificados", () => {
    const [meta] = resumirFechamento(linhas);
    expect(meta.platform).toBe("meta");
    expect(meta.leads).toBe(538);
    expect(meta.classified).toBe(183);
    expect(meta.rate).toBe(16.9);
  });

  it("aguenta lista vazia e nula", () => {
    expect(resumirFechamento([])).toEqual([]);
    expect(resumirFechamento(null)).toEqual([]);
  });

  it("devolve taxa nula quando nada foi classificado", () => {
    const [linha] = resumirFechamento([
      { plataforma: "google", leads: "12", classificados: "0", ganhos: "0" }
    ]);
    expect(linha.rate).toBeNull();
  });
});

describe("resumirFechamentoTotal", () => {
  it("vem do banco, e não da soma das plataformas", () => {
    const total = resumirFechamentoTotal({
      leads: "1159",
      fechados: "1055",
      comMotivo: "255",
      classificados: "231",
      ganhos: "41"
    });
    expect(total.rate).toBe(17.7);
    expect(total.classified).toBe(231);
  });

  it("não estoura com payload ausente", () => {
    const total = resumirFechamentoTotal(null);
    expect(total.leads).toBe(0);
    expect(total.rate).toBeNull();
  });
});

describe("resumirCampanhas e resumirMotivosPorOrigem", () => {
  it("levam a taxa pronta para a tabela", () => {
    const [c] = resumirCampanhas([
      {
        plataforma: "meta",
        titulo: "ECONOMIZE NO REPARO",
        id: "120210",
        leads: "106",
        classificados: "40",
        ganhos: "8"
      }
    ]);
    expect(c.rate).toBe(20);
    expect(c.title).toBe("ECONOMIZE NO REPARO");
  });

  it("preservam o desfecho de cada motivo, que é o que colore a barra", () => {
    const [m] = resumirMotivosPorOrigem([
      {
        plataforma: "google",
        id: 2,
        nome: "2 - Cliente não respondeu",
        resultado: "perda",
        total: "25"
      }
    ]);
    expect(m.outcome).toBe("perda");
    expect(m.total).toBe(25);
  });
});

describe("o filtro por resultado", () => {
  it("aceita só a lista fechada", () => {
    expect(toFiltroDeResultado("ganho")).toBe("ganho");
    expect(toFiltroDeResultado("sem_motivo")).toBe("sem_motivo");
    expect(toFiltroDeResultado("venda")).toBeNull();
    expect(toFiltroDeResultado(undefined)).toBeNull();
    expect(toFiltroDeResultado(["ganho"])).toBeNull();
  });

  it("usa a MESMA expressão da CTE", () => {
    const cond = condicaoDeResultado("perda", "Ticket");
    expect(cond).toContain(RESULTADO_SQL("f2", "cr2"));
    expect(cond).toContain(`= 'perda'`);
    expect(cond).toContain(`"Ticket"."id" IN (`);
    // A CTE lê a mesma função — mudar uma sem a outra é impossível.
    expect(origemCte("filtered")).toContain(RESULTADO_SQL("f", "cr"));
  });

  it("'sem motivo' exige o atendimento finalizado", () => {
    const cond = condicaoDeResultado("sem_motivo");
    expect(cond).toContain(`f2."status" = 'closed'`);
    expect(cond).toMatch(/END IS NULL/);
  });
});

describe("o filtro por campanha", () => {
  it("normaliza a lista: apara, ignora vazio, repetido e o que não é texto", () => {
    expect(toCampanhas(undefined)).toEqual([]);
    expect(toCampanhas("")).toEqual([]);
    expect(toCampanhas(" Google ")).toEqual(["Google"]);
    expect(toCampanhas(["A", "A", " ", 42, null, "B"])).toEqual(["A", "B"]);
  });

  it("tem teto", () => {
    const muitas = Array.from({ length: 80 }, (_, i) => `c${i}`);
    expect(toCampanhas(muitas)).toHaveLength(MAX_CAMPANHAS_NO_FILTRO);
  });

  it("o texto vai em hex e volta como UTF-8 — nada do original chega ao SQL", () => {
    const nome = `Olá, vim do "Google": 100% [g7f3a2b]`;
    const literal = literalDeTexto(nome);
    expect(literal).not.toContain(nome);
    expect(literal).not.toContain("Google");
    expect(literal).toMatch(/^convert_from\(decode\('[0-9a-f]+', 'hex'\), 'UTF8'\)$/);
    // Decodifica de volta para o mesmo texto, acento incluído.
    const hex = literal.match(/decode\('([0-9a-f]+)'/)![1];
    expect(Buffer.from(hex, "hex").toString("utf8")).toBe(nome);
  });

  it("compara pelo MESMO rótulo que agrupa a tabela de campanhas", () => {
    const cond = condicaoDeCampanha(["A", "B"], "Ticket");
    expect(cond).toContain(ROTULO_SQL("r3", "o3"));
    expect(cond).toContain(`"Ticket"."id" IN (`);
    expect((cond.match(/convert_from\(decode\(/g) || []).length).toBe(2);
  });

  it("não deixa parâmetro nomeado sem valor, mesmo com dois-pontos no nome", () => {
    const cond = condicaoDeCampanha(["Promo: agora", ":x"]);
    const suspeitos = cond.match(/(?<!:):[a-zA-Z_][a-zA-Z0-9_]*/g) || [];
    expect(suspeitos).toEqual([]);
  });
});

describe("a origem por linha", () => {
  it("resolve plataforma, campanha e resultado pelas expressões únicas", () => {
    const sql = origemPorTicketSql([1, 2, "3" as any]);
    expect(sql).toContain(`f."id" IN (1,2,3)`);
    expect(sql).toContain(PLATAFORMA_SQL("r", "o"));
    expect(sql).toContain(ROTULO_SQL("r", "o"));
    expect(sql).toContain(RESULTADO_SQL("f", "cr"));
  });

  it("plataforma e campanha ficam NULAS sem origem conhecida", () => {
    const sql = origemPorTicketSql([1]);
    expect(sql).toMatch(
      /CASE WHEN r\."id" IS NOT NULL OR o\."id" IS NOT NULL\s+THEN CASE WHEN r\."id" IS NOT NULL THEN 'meta'/
    );
  });
});
