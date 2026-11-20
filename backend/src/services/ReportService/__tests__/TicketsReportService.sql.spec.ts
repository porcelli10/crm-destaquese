/*
 * O SQL que chega ao driver.
 *
 * Mesma razão do `SqlDosMarcadores.spec.ts`: as duas quebras que este projeto
 * já levou em consulta crua não aparecem no `tsc`, nem em teste com model
 * mockado, nem rodando a consulta no `psql` — só na chamada. Aqui o risco é
 * outro e é o mesmo de sempre: a consulta de agregados é montada por
 * concatenação de sete blocos, e uma vírgula a mais entre CTEs derruba o
 * relatório inteiro para todas as empresas ao mesmo tempo.
 */

jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn() }
}));

jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), count: jest.fn() }
}));

import TicketsReportService from "../TicketsReportService";
import sequelize from "../../../database";
import Ticket from "../../../models/Ticket";
import { GUARDA_DE_ENVIO } from "../canalDeResposta";
import { AGENDOU_SQL } from "../agendamento";

const mock = (fn: any) => fn as jest.Mock;

const sqlDaChamada = (n = 0): string =>
  String(mock(sequelize.query).mock.calls[n][0]);

/**
 * Acha a consulta pelo CONTEÚDO, e não pela posição.
 *
 * As consultas deste serviço já são três (agregados, período anterior, linhas)
 * e a ordem muda quando alguém acrescenta uma quarta. Procurar por um trecho
 * conhecido faz o teste continuar protegendo o que ele quer proteger em vez de
 * quebrar por causa de um índice.
 */
const sqlQueContem = (trecho: string): string | undefined =>
  mock(sequelize.query).mock.calls
    .map((c: any[]) => String(c[0]))
    .find((sql: string) => sql.includes(trecho));

beforeEach(() => {
  jest.clearAllMocks();
  mock(sequelize.query).mockResolvedValue([]);
  mock(Ticket.findAll).mockResolvedValue([]);
  mock(Ticket.count).mockResolvedValue(0);
});

const rodar = (params: any = {}) =>
  TicketsReportService({
    companyId: 18,
    dateFrom: "2026-08-01",
    dateTo: "2026-08-19",
    ...params
  });

describe("a consulta de agregados", () => {
  it("declara as CTEs de envio depois das de tempo, com uma vírgula entre elas", async () => {
    await rodar();
    const sql = sqlDaChamada(0);

    expect(sql).toContain("WITH filtered AS");
    expect(sql).toContain("envm AS (");
    expect(sql).toContain("env AS (");
    // A vírgula entre o último bloco de messageTimes e o primeiro de envios.
    // Sem ela o Postgres para em "syntax error at or near envm", e o
    // relatório cai para todas as empresas de uma vez.
    expect(sql).toMatch(/\)\s*,\s*\n\s*\n?\s*envm AS \(/);
    expect(sql.indexOf("resol AS")).toBeLessThan(sql.indexOf("envm AS"));
  });

  it("não deixa dois-pontos soltos para o Sequelize ler como replacement", async () => {
    await rodar();
    // O lookbehind existe porque o cast do Postgres (`'[]'::json`, `::date`)
    // tem dois-pontos e NÃO é replacement — o Sequelize também o ignora. Sem
    // essa distinção o teste acusaria a consulta inteira e ninguém acreditaria
    // nele na próxima vez.
    expect(sqlDaChamada(0)).not.toMatch(/(?<!:):[a-zA-Z_]/);
  });

  it("classifica o atendimento sem resposta como 'none', e não o descarta", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    // 2.017 dos 4.771 atendimentos do último mês não têm resposta nenhuma. Com
    // JOIN em vez de LEFT JOIN eles sumiriam da repartição, e o celular
    // apareceria maior do que é.
    expect(sql).toContain(`FROM filtered f
          LEFT JOIN env e ON e."ticketId" = f."id"`);
  });

  it("conta a resposta sem autoria, que é a cobertura da métrica", async () => {
    await rodar();
    expect(sqlDaChamada(0)).toContain(
      `(SELECT count(*) FROM envm WHERE vale AND "origin" IS NULL) AS "msgUnknown"`
    );
  });

  it("mantém a resposta importada FORA de todo percentual", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    // Ela é contada para a tela poder dizer "respondido fora do CRM" em vez de
    // "sem resposta" — mas não entra em nenhuma das contas de adoção, senão
    // uma importação antiga mexeria no número do mês.
    expect(sql).toContain(`(SELECT count(*) FROM envm WHERE NOT vale)`);
    expect(sql).toContain(`FROM envm WHERE vale AND "origin" = 'phone'`);
    expect(sql).toContain(`WHERE vale AND "origin" IN ('phone', 'user', 'ai')`);
    expect(sql).toContain(`WHERE em.vale AND em."origin" = 'user'`);
  });

  it("quebra por atendente só o que saiu do CRM", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    const porAtendente = sql.slice(sql.indexOf(`JOIN "Users" u`));
    expect(porAtendente).toContain(`em."origin" = 'user'`);
    // Se o celular entrasse aqui, ele seria creditado a quem o `Messages.userId`
    // apontasse — e ele aponta para ninguém em 100% dos casos.
    expect(porAtendente.slice(0, 200)).not.toContain("'phone'");
  });
});

describe("o filtro por onde respondeu", () => {
  it("entra na cláusula quando o valor é conhecido", async () => {
    await rodar({ answeredVia: "phone" });
    expect(sqlDaChamada(0)).toContain(`m_c."origin" = 'phone'`);
  });

  it("é ignorado quando o valor não está na lista", async () => {
    await rodar({ answeredVia: "'; DROP TABLE \"Tickets\"; --" });
    const sql = sqlDaChamada(0);
    expect(sql).not.toContain("DROP TABLE");
    expect(sql).not.toContain("m_c.");
  });

  it("chega à LISTAGEM também, e não só ao resumo", async () => {
    await rodar({ answeredVia: "crm" });
    // O `where` da listagem vai como literal no findAll. Resumo e lista saem do
    // mesmo `buildWhere` de propósito: um resumo que não bate com a tabela
    // embaixo dele é pior do que não ter resumo.
    const where = String(mock(Ticket.findAll).mock.calls[0][0].where.val);
    expect(where).toContain(`m_c."origin" = 'user'`);
    expect(where).toContain(GUARDA_DE_ENVIO("m_c", `"Ticket"`));
  });
});

/*
 * A PAGINAÇÃO da tabela.
 *
 * A tela trocou rolagem infinita por páginas, e virar a página não pode
 * pagar os 2,4 s do resumo — ele descreve o PERÍODO, não a página. O que
 * sobra a partir da segunda é o total, e ele precisa dar o MESMO número do
 * resumo: divergindo, o rodapé diria "de 1.940" numa lista de outro tamanho.
 */
describe("a paginação da tabela", () => {
  it("a primeira página calcula o resumo; as seguintes, não", async () => {
    await rodar();
    const naPrimeira = mock(sequelize.query).mock.calls.length;

    jest.clearAllMocks();
    mock(sequelize.query).mockResolvedValue([]);
    mock(Ticket.findAll).mockResolvedValue([]);
    mock(Ticket.count).mockResolvedValue(0);

    await rodar({ pageNumber: "2" });

    expect(naPrimeira).toBeGreaterThan(0);
    expect(mock(sequelize.query)).not.toHaveBeenCalled();
  });

  it("o total da página 2 sai do MESMO `where` da listagem", async () => {
    /*
     * A CTE `filtered` do resumo é literalmente
     * `FROM "Tickets" AS "Ticket" WHERE ${where}`, com o mesmo alias que o
     * `count` do model usa. Este teste trava a equivalência: se alguém mexer
     * num dos dois, os números do rodapé passam a discordar do resumo — e
     * ninguém liga uma coisa à outra olhando a tela.
     */
    await rodar({ pageNumber: "2" });

    const doCount = String(mock(Ticket.count).mock.calls[0][0].where.val);
    const doFindAll = String(mock(Ticket.findAll).mock.calls[0][0].where.val);

    expect(doCount).toBe(doFindAll);
  });

  it("a primeira página NÃO paga a contagem extra", async () => {
    // Lá o total já vem do resumo; contar de novo seria uma consulta a mais
    // para chegar ao mesmo número.
    await rodar();
    expect(mock(Ticket.count)).not.toHaveBeenCalled();
  });

  it("o `pageSize` é limitado, e o servidor devolve o que VALEU", async () => {
    // O número vem da query string: um `pageSize=999999` faria o servidor
    // montar todos os atendimentos do período num JSON só.
    mock(Ticket.findAll).mockResolvedValue([]);

    const r = await rodar({ pageSize: "999999" });

    expect(r.pageSize).toBe(100);
    expect(mock(Ticket.findAll).mock.calls[0][0].limit).toBe(100);
  });

  it("`pageSize` inválido cai no padrão de 30", async () => {
    const r = await rodar({ pageSize: "abc" });
    expect(r.pageSize).toBe(30);
  });

  it("o offset acompanha o tamanho escolhido", async () => {
    // Com 50 por página, a página 3 começa na linha 101 — não na 61, que é
    // onde o padrão de 30 começaria.
    await rodar({ pageNumber: "3", pageSize: "50" });

    expect(mock(Ticket.findAll).mock.calls[0][0].offset).toBe(100);
  });
});

describe("a consulta por linha da tabela", () => {
  it("não é feita quando a página não tem nenhum atendimento", async () => {
    await rodar();
    // Um `IN ()` vazio é erro de sintaxe no Postgres — a consulta por linha não
    // pode nem ser montada sem ids.
    expect(sqlQueContem('m."ticketId" IN (')).toBeUndefined();
    expect(sqlQueContem('"Ticket"."id" IN (')).toBeUndefined();
  });

  it("usa a MESMA guarda e a MESMA classificação do resumo", async () => {
    mock(Ticket.findAll).mockResolvedValue([
      { id: 7, status: "closed", createdAt: new Date(), tags: [] }
    ]);

    await rodar();
    const sql = String(sqlQueContem('m."ticketId" IN ('));

    expect(sql).toContain(GUARDA_DE_ENVIO("m", "t"));
    expect(sql).toContain("'both'");
    expect(sql).toContain(`WHERE m."ticketId" IN (7)`);
    // A 1ª resposta por linha tinha de ignorar o histórico anexado, como o
    // cartão já fazia — sem isso a coluna mede uma conversa de meses atrás nas
    // empresas que importaram histórico.
    // ... e o histórico da Coexistência, que NÃO marca importedHistory: só a
    // data o separa. É a mesma guarda de `messageTimes`.
    expect(sql).toContain(
      `min(m."createdAt") FILTER (WHERE NOT m."fromMe" AND NOT m."importedHistory" AND m."createdAt" >= t."createdAt")`
    );
    // Sem a empresa no filtro o Postgres não usa o índice (companyId, ticketId).
    expect(sql).toMatch(/AND m\."companyId" = \d+/);
  });

  it("marca quem agendou pela MESMA expressão do cartão", async () => {
    mock(Ticket.findAll).mockResolvedValue([
      { id: 7, status: "closed", createdAt: new Date(), tags: [] }
    ]);

    await rodar();
    const sql = String(sqlQueContem('"Ticket"."id" IN (7)'));
    expect(sql).toContain(AGENDOU_SQL("Ticket"));
  });
});

describe("a taxa de agendamento", () => {
  it("resolve 'agendou' UMA vez, numa CTE, e o cartão e o gráfico leem dela", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    expect(sql).toContain("agend AS (");
    expect(sql).toContain(`(SELECT count(*) FROM agend WHERE "agendou") AS "scheduled"`);
    expect(sql).toContain(`AS "monthlyScheduled"`);
    expect(sql).toContain(`to_char(date_trunc('month', a."createdAt"), 'YYYY-MM')`);
  });

  it("o gráfico mensal NÃO usa a expressão correlacionada", async () => {
    // Dentro de `count(*) FILTER (...)` com GROUP BY o Postgres não consegue
    // transformar os EXISTS em semi-join: executa as duas subconsultas por
    // linha. Medido na IBTECH, custava 1.231 ms — o item mais caro do
    // relatório inteiro. Nada no tsc acusaria a volta ao caminho lento.
    await rodar();
    const sql = sqlDaChamada(0);
    const grafico = sql.slice(
      sql.indexOf("json_agg(ms ORDER BY ms.mes)"),
      sql.indexOf('AS "monthlyScheduled"')
    );
    expect(grafico).not.toContain("EXISTS");
    expect(grafico).toContain('a."agendou"');
  });

  it("compara com o período anterior de MESMA duração, com os mesmos filtros", async () => {
    await rodar({ answeredVia: "crm" });
    // 01 a 19/08 são 19 dias; os 19 anteriores terminam em 31/07.
    const anterior = String(sqlQueContem("2026-07-31 23:59:59"));
    expect(anterior).toContain("2026-07-13 00:00:00");
    // O filtro da tela vale nos DOIS lados, senão a comparação seria entre
    // recortes diferentes e a variação não significaria nada.
    expect(anterior).toContain(`m_c."origin" = 'user'`);
    expect(anterior).toContain(`AS agendaram`);
  });

  it("sem período escolhido, não há o que comparar", async () => {
    await rodar({ dateFrom: undefined, dateTo: undefined });
    // Duas consultas viram uma: nada de inventar "o mês passado" para quem não
    // filtrou período nenhum.
    expect(mock(sequelize.query)).toHaveBeenCalledTimes(1);
  });

  it("o filtro 'só quem agendou' chega à LISTAGEM também", async () => {
    await rodar({ scheduled: "yes" });
    const where = String(mock(Ticket.findAll).mock.calls[0][0].where.val);
    expect(where).toContain(AGENDOU_SQL("Ticket"));
  });

  it("valor de filtro fora da lista é ignorado, não entra em SQL cru", async () => {
    await rodar({ scheduled: "'; DROP TABLE \"Tickets\"; --" });
    const sql = sqlDaChamada(0);
    expect(sql).not.toContain("DROP TABLE");
    // O cartão conta agendamentos SEMPRE, então a expressão aparece no SQL de
    // qualquer forma. O que não pode acontecer é ela virar FILTRO: o recorte
    // do relatório tem de continuar o mesmo.
    const onde = sql.slice(sql.indexOf("FROM \"Tickets\" AS \"Ticket\""), sql.indexOf("),"));
    expect(onde).not.toContain("cfag");
    const where = String(mock(Ticket.findAll).mock.calls[0][0].where.val);
    expect(where).not.toContain("cfag");
  });
});

describe("a espera na coluna Suporte", () => {
  it("declara a CTE depois das de envio, com a vírgula entre elas", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    // Sem a vírgula o Postgres para em "syntax error at or near sup", e o
    // relatório cai para todas as empresas de uma vez.
    expect(sql).toMatch(/\)\s*,\s*\n\s*\n?\s*sup AS \(/);
    expect(sql.indexOf("env AS")).toBeLessThan(sql.indexOf("sup AS"));
    expect(sql.indexOf("sup AS")).toBeLessThan(sql.indexOf("supw AS"));
  });

  it("os agregados leem da CTE, não de subconsulta correlacionada", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    expect(sql).toContain('FROM supw w WHERE w."resposta" IS NOT NULL');
    expect(sql).toContain('AS "supportWaiting"');
    // A varredura de Messages tem de acontecer UMA vez, dentro da CTE. Fora
    // dela, a consulta levava 5,0 s na IBTECH.
    const foraDaCte = sql.slice(sql.indexOf("SELECT\n"));
    expect(foraDaCte).not.toContain('FROM "Messages" msup');
  });

  it("o filtro dos parados chega à LISTAGEM também", async () => {
    await rodar({ supportWait: "waiting" });
    const where = String(mock(Ticket.findAll).mock.calls[0][0].where.val);
    expect(where).toContain(`"Ticket"."status" <> 'closed'`);
    expect(where).toContain("'suporte'");
  });

  it("valor fora da lista é ignorado, não vira filtro", async () => {
    await rodar({ supportWait: "'; DROP TABLE \"Tickets\"; --" });
    const where = String(mock(Ticket.findAll).mock.calls[0][0].where.val);
    expect(where).not.toContain("DROP TABLE");
    expect(where).not.toContain("'suporte'");
  });

  it("a consulta por linha traz a espera com as MESMAS expressões", async () => {
    mock(Ticket.findAll).mockResolvedValue([
      { id: 7, status: "closed", createdAt: new Date(), tags: [] }
    ]);
    await rodar();
    const sql = String(sqlQueContem('"Ticket"."id" IN (7)'));
    expect(sql).toContain("AS entrada_suporte");
    expect(sql).toContain("AS resposta_suporte");
    expect(sql).toContain("AS parado");
  });
});

describe("o tempo até a 1ª resposta ignora conversa anterior ao atendimento", () => {
  it("a CTE `msg` tem as DUAS proteções, não só a do importedHistory", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    const msg = sql.slice(sql.indexOf("msg AS ("), sql.indexOf("resp AS ("));

    // 1) importação de CSV de outro CRM — marca a coluna.
    expect(msg).toContain('NOT m."importedHistory"');
    // 2) histórico de 180 dias da Coexistência — NÃO marca. Só a data separa.
    //
    // Sem esta segunda linha, medido na Tupã em 2026-08-20: 104 dos 117 pares
    // contados vinham de conversas anteriores à abertura do ticket, e a
    // mediana aparecia como 1,0 min quando a real é 2,5. O ticket 25094 abriu
    // em 12/08 e o relatório media duas mensagens de 19/05 como "1 minuto".
    expect(msg).toContain('m."createdAt" >= f."createdAt"');
  });

  it("o Dashboard usa a MESMA CTE, então muda junto", () => {
    // Duas implementações da mesma métrica divergem, e o sistema mostrando
    // tempos diferentes em duas telas é pior do que uma tela só.
    const fonte = require("fs").readFileSync(
      require.resolve("../DashbardDataService").replace(/\.js$/, ".ts"),
      "utf8"
    );
    expect(fonte).toContain("messageTimesCtes");
  });
});

/*
 * O corte de "com conversa no período" é o único da tela que NÃO sai do
 * `Ticket.createdAt`. É essa diferença que faz o cartão responder "quanto
 * trabalho houve" em vez de "quantas conversas nasceram" — e é ela que um
 * refactor distraído desfaz sem quebrar teste nenhum.
 */
describe("os atendimentos com conversa no período", () => {
  const bloco = (sql: string): string =>
    sql.slice(sql.indexOf('AS "total"'), sql.indexOf('AS "withActivity"'));

  it("corta pela data da MENSAGEM, não pela abertura do atendimento", async () => {
    await rodar();
    const sql = sqlDaChamada(0);

    expect(sql).toContain('AS "withActivity"');
    const trecho = bloco(sql);
    expect(trecho).toContain('mov."createdAt" >= \'2026-08-01 00:00:00-03:00\'');
    expect(trecho).toContain(
      'mov."createdAt" <= \'2026-08-19 23:59:59.999-03:00\''
    );
    // Se aparecesse aqui, o cartão voltaria a contar quem ABRIU no período —
    // que é exatamente o número do cartão ao lado.
    expect(trecho).not.toContain('"Ticket"."createdAt" >=');
  });

  it("mantém os demais filtros da tela", async () => {
    await rodar({ whatsappIds: ["33"] });
    const trecho = bloco(sqlDaChamada(0));

    // Quem escolheu uma conexão quer o movimento DAQUELA conexão. Sem isto, o
    // cartão contaria a empresa inteira ao lado de um total filtrado.
    expect(trecho).toContain('"Ticket"."whatsappId" IN (33)');
    expect(trecho).toContain('"Ticket"."companyId" = 18');
    expect(trecho).toContain('"Ticket"."importedHistory" = false');
  });

  it("não varre a tabela de mensagens quando não há período escolhido", async () => {
    await rodar({ dateFrom: undefined, dateTo: undefined });
    const sql = sqlDaChamada(0);

    // Sem data, "no período" não quer dizer nada — e perguntar custaria uma
    // varredura da tabela inteira para devolver quase o total.
    expect(sql).toContain('NULL::bigint AS "withActivity"');
    expect(sql).not.toContain('FROM "Messages" mov');
  });

  it("não conta conversa importada como movimento", async () => {
    await rodar();
    expect(bloco(sqlDaChamada(0))).toContain('NOT mov."importedHistory"');
  });

  it("usa um alias próprio, para não prender as subconsultas do filtro", async () => {
    // `condicaoDeCanal` e a espera no Suporte trazem subconsultas em
    // `Messages` com aliases próprios. Um alias repetido aqui as amarraria à
    // mensagem de fora, e o filtro passaria a responder outra coisa — sem erro
    // de sintaxe para acusar.
    await rodar({ answeredVia: "crm" });
    const trecho = bloco(sqlDaChamada(0));

    expect(trecho).toContain('FROM "Messages" mov');
    expect(trecho).toContain('FROM "Messages" m_c');
  });
});

describe("as vendas", () => {
  it("a CTE `filtered` carrega valor e funil, e a CTE `vendas` entra na consulta", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    expect(sql).toContain(`"Ticket"."value", "Ticket"."pipelineId"`);
    expect(sql).toContain(`vendas AS (`);
    expect(sql).toContain(`FROM filtered f
        LEFT JOIN "Pipelines" p`);
    expect(sql).toContain(`AS "salesCount"`);
    expect(sql).toContain(`AS "salesValue"`);
    expect(sql).toContain(`AS "cohortSalesCount"`);
    expect(sql).toContain(`AS "valueOutsideClosing"`);
  });

  it("o dinheiro corta pela data da VENDA, sobre os atendimentos do recorte SEM as datas", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    // As CTEs do período vêm ANTES da coorte (que consulta `fechadas_base`), e
    // há uma vírgula entre elas: sem ela, ou na ordem inversa, o relatório cai
    // para todas as empresas de uma vez.
    expect(sql).toMatch(/vendas_periodo_base AS \([\s\S]*?\)\s*,\s*vendas AS \(/);
    expect(sql.indexOf("fechadas_base AS (")).toBeLessThan(sql.indexOf("vendas AS ("));
    expect(sql).toContain(`OR EXISTS (SELECT 1 FROM fechadas_base fb WHERE fb."id" = f."id")) AS "naColunaDeFechamento"`);
    expect(sql).toContain(`vendas_periodo AS (`);
    expect(sql).toContain(`WHERE v."id" IN (SELECT tk."id" FROM filaAgora tk)`);
    expect(sql).toContain(`v."vendeuEm" >= '2026-08-01 00:00:00-03:00'`);
    expect(sql).toContain(`v."vendeuEm" <= '2026-08-19 23:59:59.999-03:00'`);
    expect(sql).toContain(`(SELECT count(*) FROM vendas_periodo) AS "salesCount"`);
  });

  it("o funil padrão é o da EMPRESA do filtro", async () => {
    await rodar({ companyId: 21 });
    const sql = sqlDaChamada(0);
    expect(sql).toContain(`WHERE pp."companyId" = 21`);
  });

  it("o resumo devolve as vendas prontas, com taxa e ticket médio", async () => {
    mock(sequelize.query).mockResolvedValue({
      total: "40",
      salesCount: "2",
      salesValue: "7000",
      cohortSalesCount: "1",
      valueOutsideClosing: "1"
    } as any);
    const r: any = await rodar();
    expect(r.summary.sales).toEqual({
      count: 2,
      value: 7000,
      averageTicket: 3500,
      // 1 dos 40 abertos no período virou venda — e não 2 ÷ 40.
      cohortCount: 1,
      conversionRate: 2.5,
      valueOutsideClosing: 1,
      commission: 0,
      salesWithoutCommission: 0,
      commissionByUser: []
    });
  });
});

describe("o filtro por campanha e por resultado", () => {
  it("a campanha entra em HEX, e o texto original nunca chega ao driver", async () => {
    // O nome vem da primeira linha de um anúncio: aspas, dois-pontos e o que
    // mais o anunciante escreveu. Um `:` cru ali seria um replacement do
    // Sequelize no dia em que alguém passasse `replacements` a esta consulta.
    const nome = `Promoção: "50% OFF" agora`;
    await rodar({ campaigns: [nome] });
    const sql = sqlDaChamada(0);
    expect(sql).not.toContain(nome);
    expect(sql).not.toContain("50% OFF");
    expect(sql).toContain(
      `convert_from(decode('${Buffer.from(nome, "utf8").toString("hex")}', 'hex'), 'UTF8')`
    );
    // E a condição usa o MESMO rótulo que agrupa a tabela de campanhas.
    expect(sql).toContain(`split_part(btrim(r3."body"), chr(10), 1)`);
  });

  it("o filtro de campanha chega à LISTAGEM também", async () => {
    await rodar({ campaigns: ["ECONOMIZE NO REPARO"] });
    const where = String(mock(Ticket.findAll).mock.calls[0][0].where.val);
    expect(where).toContain("convert_from(decode(");
  });

  it("o resultado usa a MESMA expressão da CTE de origem", async () => {
    await rodar({ outcome: "ganho" });
    const sql = sqlDaChamada(0);
    expect(sql).toContain(`coalesce(cr2."outcome", 'neutro')`);
    expect(sql).toContain(`= 'ganho'`);
  });

  it("'sem motivo' é o FINALIZADO sem motivo, não qualquer aberto", async () => {
    await rodar({ outcome: "sem_motivo" });
    const sql = sqlDaChamada(0);
    expect(sql).toContain(`f2."status" = 'closed' AND`);
    expect(sql).toMatch(/END IS NULL/);
  });

  it("resultado fora da lista é ignorado, não entra em SQL cru", async () => {
    await rodar({ outcome: "venda'; DROP TABLE" });
    const sql = sqlDaChamada(0);
    expect(sql).not.toContain("DROP TABLE");
    expect(sql).not.toContain(`LEFT JOIN "TicketCloseReasons" cr2`);
  });

  it("a consulta por linha traz origem e resultado com as MESMAS expressões", async () => {
    mock(Ticket.findAll).mockResolvedValue([
      { id: 7, tags: [], closeReason: "1 - Venda" } as any
    ]);
    mock(sequelize.query).mockImplementation(async (sql: any) =>
      String(sql).includes("AS resultado") && String(sql).includes(`f."id" IN (7)`)
        ? ([{ id: 7, plataforma: "meta", campanha: "Anúncio X", resultado: "ganho" }] as any)
        : ([] as any)
    );
    const r: any = await rodar({ pageNumber: "2" });
    expect(r.tickets[0].origin).toEqual({ platform: "meta", campaign: "Anúncio X" });
    expect(r.tickets[0].outcome).toBe("ganho");

    const porLinha = sqlQueContem("AS resultado")!;
    expect(porLinha).toContain(`coalesce(cr."outcome", 'neutro')`);
    expect(porLinha).toContain(`split_part(btrim(r."body"), chr(10), 1)`);
  });

  it("linha sem origem conhecida vem com origem NULA, não 'outra'", async () => {
    mock(Ticket.findAll).mockResolvedValue([{ id: 8, tags: [] } as any]);
    mock(sequelize.query).mockImplementation(async (sql: any) =>
      String(sql).includes("AS resultado")
        ? ([{ id: 8, plataforma: null, campanha: null, resultado: null }] as any)
        : ([] as any)
    );
    const r: any = await rodar({ pageNumber: "2" });
    expect(r.tickets[0].origin).toBeNull();
    expect(r.tickets[0].outcome).toBeNull();
  });
});

/*
 * Origem dita à mão (2026-09-29). As expressões de origem leem
 * `f."leadSource"` sobre a CTE `filtered`: se a coluna não estiver no SELECT
 * dela, o Postgres para em "column f.leadSource does not exist" e o relatório
 * cai para todas as empresas — erro que nenhum `tsc` pega.
 */
describe("a origem dita à mão", () => {
  it("a CTE filtered carrega a coluna leadSource que as expressões de origem leem", async () => {
    await rodar();
    const sql = sqlDaChamada(0);
    const cte = sql.slice(sql.indexOf("WITH filtered AS"), sql.indexOf("filaAgora AS"));
    expect(cte).toContain(`"Ticket"."leadSource"`);
    expect(sql).toContain(`f."leadSource"`);
  });

  it("o filtro de plataforma aceita as origens do card e continua recusando lixo", async () => {
    await rodar({ platforms: ["indicacao", "fachada", "google", "x'; drop"] });
    const sql = sqlQueContem("t2.\"leadSource\"") || "";
    expect(sql).toContain(`IN ('indicacao','fachada','google')`);
    expect(sql).not.toContain("drop");
  });

  it("'veio de anúncio' usa a mesma régua da fatia Meta", async () => {
    await rodar();
    expect(sqlDaChamada(0)).toMatch(/JOIN "TicketReferrals" r ON r\."ticketId" = f\."id"\s+LEFT JOIN "TicketOrigins" o ON o\."ticketId" = f\."id"\s+WHERE CASE WHEN/);
  });
});
