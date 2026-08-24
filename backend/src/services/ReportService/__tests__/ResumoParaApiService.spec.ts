jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

jest.mock("../TicketsReportService", () => ({
  __esModule: true,
  default: jest.fn(),
  resumoDoRelatorio: jest.fn()
}));

import ResumoParaApiService, {
  limparCacheDoResumo
} from "../ResumoParaApiService";
import { resumoDoRelatorio } from "../TicketsReportService";
import Whatsapp from "../../../models/Whatsapp";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const CONEXAO_VAREJO = { id: 33, companyId: 21 };

/** `AppError` não estende `Error` — `toThrow(AppError)` não casa neste projeto. */
const erroDe = (p: Promise<any>) => p.catch(e => e);

/** Os filtros com que o serviço do relatório foi chamado. */
const filtros = (n = 0): any => mock(resumoDoRelatorio).mock.calls[n][0];

beforeEach(() => {
  jest.clearAllMocks();
  limparCacheDoResumo();
  mock(Whatsapp.findByPk).mockResolvedValue(CONEXAO_VAREJO);
  mock(resumoDoRelatorio).mockResolvedValue({
    summary: { total: 122, closedWithReason: 40 },
    charts: {
      daily: [{ date: "2026-08-23", ai: 1, human: 2 }],
      byCloseReason: [{ id: 3, name: "Venda concluída", total: 40 }]
    }
  });
});

describe("a empresa vem da CONEXÃO", () => {
  it("usa o companyId da conexão que autenticou", async () => {
    await ResumoParaApiService({ whatsappId: 33 });
    expect(filtros().companyId).toBe(21);
  });

  it("não existe como pedir outra empresa", async () => {
    // O ponto: mesmo mandando `companyId` na query, o que vale é o da conexão.
    // Sem isto, um token qualquer leria o movimento de todos os clientes.
    await ResumoParaApiService({ whatsappId: 33, companyId: 9 } as any);
    expect(filtros().companyId).toBe(21);
  });

  it("conexão inexistente é 404, não empresa nenhuma", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue(null);
    const erro = await erroDe(ResumoParaApiService({ whatsappId: 999 }));
    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(404);
    expect(mock(resumoDoRelatorio)).not.toHaveBeenCalled();
  });
});

describe("o recorte por conexão", () => {
  it("por padrão é a EMPRESA INTEIRA, para casar com o painel", async () => {
    const r = await ResumoParaApiService({ whatsappId: 33 });
    expect(filtros().whatsappIds).toBeUndefined();
    expect(r.escopo.apenasEstaConexao).toBe(false);
  });

  it('"atual" recorta na conexão que autenticou, sem o chamador saber o id', async () => {
    // A Ritech tem Varejo (33) e Atacado (34), com dois agentes. Sem isto o
    // agente do Varejo relataria os atendimentos das duas pontas como se
    // fossem dele.
    const r = await ResumoParaApiService({ whatsappId: 33, conexao: "atual" });
    expect(filtros().whatsappIds).toEqual([33]);
    expect(r.escopo.apenasEstaConexao).toBe(true);
  });

  it('"atual" junto com whatsappIds é contradição, não precedência calada', async () => {
    const erro = await erroDe(
      ResumoParaApiService({
        whatsappId: 33,
        conexao: "atual",
        whatsappIds: ["34"]
      })
    );
    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(400);
  });

  it("valor desconhecido de conexao é 400 com as opções dentro", async () => {
    const erro = await erroDe(
      ResumoParaApiService({ whatsappId: 33, conexao: "varejo" })
    );
    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(400);
    expect(String(erro.message)).toMatch(/atual/);
  });
});

describe("o período", () => {
  it("sem nada escolhido vai com data, e não com a base inteira", async () => {
    const r = await ResumoParaApiService({ whatsappId: 33 });
    expect(filtros().dateFrom).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.periodo.atalho).toBe("30d");
  });

  it('"tudo" vai SEM data, e a resposta diz isso com null', async () => {
    const r = await ResumoParaApiService({ whatsappId: 33, periodo: "tudo" });
    expect(filtros().dateFrom).toBeUndefined();
    expect(r.periodo.de).toBeNull();
    expect(r.periodo.ate).toBeNull();
  });

  it("período inválido é 400 e NÃO consulta o banco", async () => {
    const erro = await erroDe(
      ResumoParaApiService({ whatsappId: 33, periodo: "semana" })
    );
    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(400);
    expect(mock(resumoDoRelatorio)).not.toHaveBeenCalled();
  });

  it("data explícita atravessa até o filtro", async () => {
    const r = await ResumoParaApiService({
      whatsappId: 33,
      dateFrom: "2026-08-01",
      dateTo: "2026-08-19"
    });
    expect(filtros().dateFrom).toBe("2026-08-01");
    expect(filtros().dateTo).toBe("2026-08-19");
    expect(r.periodo.atalho).toBeNull();
  });
});

describe("os filtros vão crus para o serviço de sempre", () => {
  it("repassa etiqueta, atendente, situação, canal e agendamento", async () => {
    await ResumoParaApiService({
      whatsappId: 33,
      status: "open",
      tagIds: ["7", "9"],
      tagMode: "all",
      userIds: ["54"],
      answeredVia: "phone",
      scheduled: "yes",
      supportWait: "waiting",
      platforms: ["google"],
      closeReasonIds: ["3"],
      queueIds: ["1"]
    });

    const f = filtros();
    expect(f.status).toBe("open");
    expect(f.tagIds).toEqual(["7", "9"]);
    expect(f.tagMode).toBe("all");
    expect(f.userIds).toEqual(["54"]);
    expect(f.answeredVia).toBe("phone");
    expect(f.scheduled).toBe("yes");
    expect(f.supportWait).toBe("waiting");
    expect(f.platforms).toEqual(["google"]);
    expect(f.closeReasonIds).toEqual(["3"]);
    expect(f.queueIds).toEqual(["1"]);
  });

  it("não valida id aqui — quem valida é o buildWhere, num lugar só", async () => {
    // Uma segunda validação é o caminho para as duas discordarem. O lixo entra
    // e é o `toIds` do relatório que o derruba.
    await ResumoParaApiService({ whatsappId: 33, userIds: ["abc", "-1"] });
    expect(filtros().userIds).toEqual(["abc", "-1"]);
  });
});

describe("a resposta", () => {
  it("é o resumo do painel, sem a lista e sem as séries temporais", async () => {
    const r = await ResumoParaApiService({ whatsappId: 33 });
    expect(r.resumo.total).toBe(122);
    expect(r).not.toHaveProperty("charts");
    expect(r).not.toHaveProperty("tickets");
    // As séries (por dia, por mês, por atendente, por etiqueta) ficam fora.
    expect(r.resumo).not.toHaveProperty("daily");
  });

  it("traz a repartição por motivo de finalização", async () => {
    // Ela vive em `charts` na organização interna, mas é agregado e não série:
    // uma linha por motivo, e o cadastro tem meia dúzia deles. O
    // `closedWithReason` sozinho é só a COBERTURA, e não responde "por que os
    // atendimentos foram fechados", que é a pergunta.
    const r = await ResumoParaApiService({ whatsappId: 33 });
    expect(r.resumo.byCloseReason).toEqual([
      { id: 3, name: "Venda concluída", total: 40 }
    ]);
    expect(r.resumo.closedWithReason).toBe(40);
  });

  it("diz o escopo — a conexão que autenticou não é o recorte", async () => {
    const r = await ResumoParaApiService({ whatsappId: 33 });
    expect(r.escopo).toEqual({
      companyId: 21,
      whatsappId: 33,
      apenasEstaConexao: false
    });
  });
});

describe("o cache", () => {
  it("a mesma pergunta não consulta duas vezes", async () => {
    await ResumoParaApiService({ whatsappId: 33, periodo: "hoje" });
    await ResumoParaApiService({ whatsappId: 33, periodo: "hoje" });
    expect(mock(resumoDoRelatorio)).toHaveBeenCalledTimes(1);
  });

  it("filtro diferente é pergunta diferente", async () => {
    await ResumoParaApiService({ whatsappId: 33, periodo: "hoje" });
    await ResumoParaApiService({ whatsappId: 33, periodo: "ontem" });
    expect(mock(resumoDoRelatorio)).toHaveBeenCalledTimes(2);
  });

  it("empresa diferente NUNCA reusa a resposta da outra", async () => {
    // A chave inclui o companyId. Sem isso, o cache viraria vazamento entre
    // clientes do CRM — o pior defeito que este arquivo poderia ter.
    await ResumoParaApiService({ whatsappId: 33, periodo: "hoje" });
    mock(Whatsapp.findByPk).mockResolvedValue({ id: 19, companyId: 9 });
    const r = await ResumoParaApiService({ whatsappId: 19, periodo: "hoje" });
    expect(mock(resumoDoRelatorio)).toHaveBeenCalledTimes(2);
    expect(r.escopo.companyId).toBe(9);
  });
});
