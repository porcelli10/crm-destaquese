import {
  CANAIS_DE_RESPOSTA,
  CLASSE_SQL,
  GUARDA_DE_ENVIO,
  condicaoDeCanal,
  enviosCte,
  resumirCanais,
  toCanalDeResposta
} from "../canalDeResposta";

/*
 * O que estes testes olham é a STRING que vai ao driver, e não o resultado —
 * o mesmo padrão de `SqlDosMarcadores.spec.ts`. Aqui isso não é preguiça: as
 * duas quebras que este projeto já levou em SQL cru (o `[[:space:]]` que o
 * Sequelize leu como replacement e o `'\s+'` que o JavaScript comeu) não
 * apareciam nem no `tsc`, nem em teste com model mockado, nem rodando a
 * consulta no psql.
 */

describe("toCanalDeResposta", () => {
  it("aceita os quatro canais, em qualquer caixa", () => {
    CANAIS_DE_RESPOSTA.forEach(canal => {
      expect(toCanalDeResposta(canal)).toBe(canal);
      expect(toCanalDeResposta(canal.toUpperCase())).toBe(canal);
    });
  });

  it("recusa o que não está na lista", () => {
    // O valor entra em SQL cru: a lista fechada É a proteção, como nos status
    // e nas plataformas de origem.
    expect(toCanalDeResposta("celular")).toBeNull();
    expect(toCanalDeResposta("' OR 1=1 --")).toBeNull();
    expect(toCanalDeResposta(undefined)).toBeNull();
    expect(toCanalDeResposta(null)).toBeNull();
    expect(toCanalDeResposta("")).toBeNull();
    expect(toCanalDeResposta(7)).toBeNull();
  });
});

describe("GUARDA_DE_ENVIO", () => {
  const guarda = GUARDA_DE_ENVIO("m", "t");

  it("conta só o que a operação enviou", () => {
    expect(guarda).toContain(`m."fromMe"`);
  });

  it("descarta o histórico importado de outro CRM", () => {
    expect(guarda).toContain(`NOT m."importedHistory"`);
  });

  it("descarta a conversa ANEXADA, que a coluna importedHistory não pega", () => {
    // A importação de 180 dias da Coexistência grava `origin: "phone"` sem
    // marcar `importedHistory` — 34.958 mensagens assim estão penduradas em
    // atendimentos reais na produção. Sem esta condição, meses de conversa do
    // aparelho entrariam num atendimento aberto ontem e o celular apareceria
    // maior do que é.
    expect(guarda).toContain(`m."createdAt" >= t."createdAt"`);
  });
});

describe("enviosCte", () => {
  const cte = enviosCte("filtered");

  it("varre Messages UMA vez para as duas CTEs", () => {
    // `envm` (mensagem a mensagem, para o gráfico e a tabela por atendente) e
    // `env` (somado por atendimento, para a classificação) saem da mesma
    // leitura. Duas varreduras custariam duas passadas na tabela mais cara do
    // banco para responder a mesma pergunta.
    expect(cte.match(/FROM "Messages"/g)).toHaveLength(1);
    expect(cte).toContain("envm AS (");
    expect(cte).toContain("env AS (");
    expect(cte).toContain("FROM envm");
  });

  it("aplica a guarda de envio", () => {
    expect(cte).toContain(GUARDA_DE_ENVIO("m", "f"));
  });

  it("separa as cinco autorias, e a ausência de autoria é uma delas", () => {
    expect(cte).toContain(`FILTER (WHERE vale AND "origin" = 'phone')`);
    expect(cte).toContain(`FILTER (WHERE vale AND "origin" = 'user')`);
    expect(cte).toContain(`FILTER (WHERE vale AND "origin" = 'ai')`);
    expect(cte).toContain(`FILTER (WHERE vale AND "origin" = 'system')`);
    // Mensagem anterior a 07/08/2026 não tem autoria. Ela precisa ser contada
    // para a tela poder dizer o tamanho do que não sabe.
    expect(cte).toContain(`FILTER (WHERE vale AND "origin" IS NULL)`);
  });

  it("conta à parte a resposta que veio de importação", () => {
    // Na IBTECH, 1.231 dos 1.235 atendimentos de agosto têm resposta e só 49
    // foram respondidos por aqui. Sem este contador a tela chamaria os outros
    // de "sem resposta", e o gestor procuraria um problema que não existe.
    expect(cte).toContain(`count(*) FILTER (WHERE NOT vale) AS fora`);
    // E o `WHERE` da CTE precisa deixá-las entrar — se a guarda estivesse aqui
    // em vez de na coluna `vale`, não haveria o que contar.
    expect(cte).toContain(`WHERE m."fromMe"\n    )`);
  });

  it("respeita o nome da CTE de quem chama", () => {
    expect(enviosCte("recorte")).toContain("JOIN recorte f");
  });
});

describe("CLASSE_SQL", () => {
  const sql = CLASSE_SQL("e.celular", "e.crm", "e.ia", "e.sem_autoria", "e.fora");

  it("decide MISTO antes de celular e de CRM", () => {
    // Se 'phone' viesse antes, todo atendimento que começou no aparelho e
    // terminou no painel seria contado como celular — e a adoção do CRM
    // ficaria pessimista justamente nos casos que provam que ele está em uso.
    const misto = sql.indexOf("'both'");
    expect(misto).toBeGreaterThan(-1);
    expect(misto).toBeLessThan(sql.indexOf("'phone'"));
    expect(misto).toBeLessThan(sql.indexOf("'crm'"));
  });

  it("decide IA depois das duas autorias humanas", () => {
    // A IA responde em quase todo atendimento. Testada primeiro, ela
    // engoliria as respostas de pessoas, que são o objeto desta métrica.
    const ia = sql.indexOf("'ai'");
    expect(ia).toBeGreaterThan(sql.indexOf("'phone'"));
    expect(ia).toBeGreaterThan(sql.indexOf("'crm'"));
  });

  it("só chama de 'sem autoria' quem não tem nenhuma das outras", () => {
    expect(sql.indexOf("'unknown'")).toBeGreaterThan(sql.indexOf("'ai'"));
  });

  it("só chama de 'sem resposta' quem também não tem resposta importada", () => {
    // 'imported' é o último antes do ELSE: qualquer resposta de verdade vence
    // a importada, e a importada vence o "ninguém respondeu".
    const importado = sql.indexOf("'imported'");
    expect(importado).toBeGreaterThan(sql.indexOf("'unknown'"));
    expect(importado).toBeLessThan(sql.indexOf("'none'"));
  });

  it("trata o LEFT JOIN sem linha como zero, e não como nulo", () => {
    // Atendimento sem resposta nenhuma não casa com `env`. Sem o coalesce, o
    // CASE cairia em nulo e o atendimento sumiria do gráfico em vez de contar
    // como 'none' — 2.017 dos 4.771 do último mês estão nessa situação.
    expect(sql).toContain("coalesce(e.celular, 0)");
    expect(sql).toContain("coalesce(e.sem_autoria, 0)");
    expect(sql).toContain("ELSE 'none'");
  });
});

describe("condicaoDeCanal", () => {
  it("celular quer dizer SÓ pelo celular", () => {
    const sql = condicaoDeCanal("phone");
    expect(sql).toContain(`m_c."origin" = 'phone'`);
    expect(sql).toContain(`NOT EXISTS`);
    expect(sql).toContain(`m_c."origin" = 'user'`);
  });

  it("misto exige os dois, sem negar nenhum", () => {
    const sql = condicaoDeCanal("both");
    expect(sql).not.toContain("NOT EXISTS");
    expect(sql).toContain(`m_c."origin" = 'phone'`);
    expect(sql).toContain(`m_c."origin" = 'user'`);
  });

  it("nenhum dos dois nega as duas autorias humanas", () => {
    expect(condicaoDeCanal("none").match(/NOT EXISTS/g)).toHaveLength(2);
  });

  it("usa a MESMA guarda do resumo", () => {
    // Filtrar "só pelo celular" e o cartão logo acima mostrar outro número é a
    // contradição mais cara que esta tela poderia produzir.
    CANAIS_DE_RESPOSTA.forEach(canal => {
      expect(condicaoDeCanal(canal)).toContain(
        GUARDA_DE_ENVIO("m_c", `"Ticket"`)
      );
    });
  });

  it("correlaciona pelo alias que o buildWhere estiver usando", () => {
    expect(condicaoDeCanal("phone", "T2")).toContain(`"T2"."id"`);
  });

  it("não deixa dois-pontos soltos para o Sequelize confundir", () => {
    // Todo `:nome` que sobra numa consulta crua vira "Named parameter has no
    // value in the given object" na chamada — sem aparecer no tsc, sem
    // aparecer no psql. A regra vale para o projeto inteiro.
    CANAIS_DE_RESPOSTA.forEach(canal => {
      expect(condicaoDeCanal(canal)).not.toMatch(/:[a-zA-Z_]/);
    });
    expect(enviosCte()).not.toMatch(/:[a-zA-Z_]/);
    expect(CLASSE_SQL("a", "b", "c", "d", "e")).not.toMatch(/:[a-zA-Z_]/);
  });
});

describe("resumirCanais", () => {
  it("preenche com zero a classe que não veio", () => {
    // A tela divide por estes números para mostrar percentual: `undefined`
    // viraria "NaN%" numa empresa que simplesmente não teve aquele caso.
    expect(resumirCanais([{ classe: "phone", total: "117" }])).toEqual({
      phone: 117,
      crm: 0,
      both: 0,
      ai: 0,
      unknown: 0,
      imported: 0,
      none: 0
    });
  });

  it("aceita a lista vazia e a ausência de lista", () => {
    expect(resumirCanais([]).phone).toBe(0);
    expect(resumirCanais(null).crm).toBe(0);
    expect(resumirCanais(undefined).none).toBe(0);
  });

  it("ignora classe que não conhece", () => {
    const resumo = resumirCanais([
      { classe: "phone", total: 2 },
      { classe: "sei-la", total: 99 }
    ]);
    expect(resumo.phone).toBe(2);
    expect(Object.values(resumo).reduce((a, b) => a + b, 0)).toBe(2);
  });

  it("lê o total como número, venha string ou não venha", () => {
    // O Postgres devolve count() como string no driver.
    expect(resumirCanais([{ classe: "crm", total: "3" }]).crm).toBe(3);
    expect(resumirCanais([{ classe: "crm", total: null }]).crm).toBe(0);
  });
});
