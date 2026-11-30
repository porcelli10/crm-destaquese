/*
 * O período do quadro: "puxar só os leads de um intervalo".
 *
 * Dois assuntos, e o segundo é o que custaria caro:
 *
 * 1. **O corte é o dia civil do BRASIL.** O container roda em UTC, e a
 *    meia-noite calculada pelo relógio do processo cai às 21h do dia anterior
 *    no Brasil: o filtro de "hoje" traria as três últimas horas de ontem e
 *    perderia as três últimas de hoje, sem erro em lugar nenhum. Por isso os
 *    testes afirmam o INSTANTE, e o `TZ` deste arquivo é UTC de propósito — a
 *    12:00 de qualquer fuso eles passariam com a implementação errada.
 *
 * 2. **A condição EMPILHA, nunca substitui.** Os dois filtros de um dia que já
 *    existiam faziam `whereCondition = { createdAt: ... }` e levavam embora o
 *    recorte do atendente, o `status`, o `importedHistory` e a guarda do
 *    fechado sem mensagem. Um atendente com data escolhida passaria a ver o
 *    quadro da empresa inteira.
 */
process.env.TZ = "UTC";

jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Message", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
// Sem conexão padrão: o recorte por conexão do atendente não entra.
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue(null) }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn(async () => ({ id: 6 }))
}));

import { Op } from "sequelize";
import ListTicketsServiceKanban from "../ListTicketsServiceKanban";
import Ticket from "../../../models/Ticket";

const buscar = Ticket.findAndCountAll as unknown as jest.Mock;

const chamar = async (extra: any = {}) => {
  buscar.mockResolvedValue({ count: 0, rows: [] });
  await ListTicketsServiceKanban({
    companyId: 1,
    userId: 7,
    queueIds: [],
    pageNumber: "1",
    ...extra
  } as any);
  return buscar.mock.calls[0][0].where as any;
};

/** As condições empilhadas em `Op.and` — é onde o período mora. */
const eCondicoes = (where: any): any[] => where[Op.and] || [];

/** A condição de data daquela coluna, se houver. */
const datas = (where: any, coluna: string): any[] =>
  eCondicoes(where)
    .filter(c => c && typeof c === "object" && coluna in c)
    .map(c => c[coluna]);

beforeEach(() => jest.clearAllMocks());

describe("o corte é o dia civil do Brasil", () => {
  it("dateFrom começa à meia-noite de -03:00 (03:00 UTC), não à do processo", async () => {
    const where = await chamar({ dateFrom: "2026-09-01" });
    const [condicao] = datas(where, "createdAt");

    expect(condicao[Op.gte].toISOString()).toBe("2026-09-01T03:00:00.000Z");
  });

  it("dateTo termina no último milissegundo do dia, em -03:00", async () => {
    const where = await chamar({ dateTo: "2026-09-30" });
    const [condicao] = datas(where, "createdAt");

    expect(condicao[Op.lte].toISOString()).toBe("2026-10-01T02:59:59.999Z");
  });

  it("aceita UMA ponta só — 'de 01/09 até hoje' é pergunta legítima", async () => {
    const where = await chamar({ dateFrom: "2026-09-01" });

    // Uma condição, e sem `Op.between`: com uma ponta só ele obrigaria a
    // inventar a outra.
    expect(datas(where, "createdAt")).toHaveLength(1);
    expect(datas(where, "createdAt")[0][Op.between]).toBeUndefined();
  });

  it("com as duas pontas, empilha duas condições sobre a mesma coluna", async () => {
    const where = await chamar({ dateFrom: "2026-09-01", dateTo: "2026-09-30" });

    expect(datas(where, "createdAt")).toHaveLength(2);
  });
});

describe("qual data o período corta", () => {
  it("por padrão é a ENTRADA do lead (createdAt), a régua dos Relatórios", async () => {
    const where = await chamar({ dateFrom: "2026-09-01" });

    expect(datas(where, "createdAt")).toHaveLength(1);
    expect(datas(where, "updatedAt")).toHaveLength(0);
  });

  it("'movimentacao' corta pelo updatedAt — o que se moveu no período", async () => {
    const where = await chamar({
      dateFrom: "2026-09-01",
      campoDeData: "movimentacao"
    });

    expect(datas(where, "updatedAt")).toHaveLength(1);
    expect(datas(where, "createdAt")).toHaveLength(0);
  });
});

describe("o que o período NÃO pode levar embora", () => {
  it("a guarda do fechado sem mensagem continua na consulta", async () => {
    // Era isto que o `whereCondition = { createdAt: ... }` apagava: sem ela o
    // lixo importado em massa (5.986 cards numa empresa) volta ao quadro.
    const where = await chamar({ dateFrom: "2026-09-01" });
    const sql = eCondicoes(where)
      .map((c: any) => c?.val || "")
      .join(" ");

    expect(sql).toContain(`"Ticket"."status" <> 'closed'`);
    expect(sql).toContain(`FROM "Messages" m`);
  });

  it("o recorte do atendente continua valendo", async () => {
    // O pior estrago possível deste filtro: o atendente escolhe um período e
    // passa a ver o atendimento de todo mundo.
    const where = await chamar({ dateFrom: "2026-09-01" });

    expect(where[Op.or]).toBeDefined();
    expect(JSON.stringify(where[Op.or])).toContain('"userId":7');
  });

  it("o status e o importedHistory continuam na consulta", async () => {
    const where = await chamar({ dateFrom: "2026-09-01", dateTo: "2026-09-30" });

    expect(where.importedHistory).toBe(false);
    expect(where.status).toBeDefined();
  });

  it("o funil continua sendo aplicado junto do período", async () => {
    const where = await chamar({ dateFrom: "2026-09-01", pipelineId: 9 });

    expect(JSON.stringify(eCondicoes(where))).toContain('"pipelineId":9');
    expect(datas(where, "createdAt")).toHaveLength(1);
  });
});

describe("sem período pedido, o quadro inteiro", () => {
  it("não acrescenta condição de data nenhuma", async () => {
    // Um padrão de "últimos 30 dias" aqui truncaria o quadro de todas as
    // empresas no dia do deploy.
    const where = await chamar();

    expect(datas(where, "createdAt")).toHaveLength(0);
    expect(datas(where, "updatedAt")).toHaveLength(0);
  });

  it("data em formato errado não vira condição", async () => {
    // Quem RECUSA com o motivo na tela é o controller. Aqui o contrato é não
    // inventar um recorte a partir de `2026/09/01`.
    const where = await chamar({ dateFrom: "2026/09/01", dateTo: "01-09-2026" });

    expect(datas(where, "createdAt")).toHaveLength(0);
  });
});
