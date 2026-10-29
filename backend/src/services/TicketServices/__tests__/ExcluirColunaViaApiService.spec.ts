/*
 * EXCLUIR coluna pela API externa (29/10). O que se protege: a coluna é do funil da CONEXÃO; com card dentro só sai
 * com `moveTo`, e os cards vão antes pelo caminho do arrastar; um card que não sai segura a coluna; a raia padrão
 * vale como destino; a exclusão em si é a do painel (DeleteService).
 */
jest.mock("../ConfigurarFunilViaApiService", () => ({
  __esModule: true,
  empresaDaConexao: jest.fn(async () => ({ id: 3, companyId: 21 })),
  funilDaEmpresa: jest.fn(async () => ({ id: 7, name: "Principal", defaultLaneName: null })),
  colunaPorNome: jest.fn()
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../TagServices/DeleteService", () => ({ __esModule: true, default: jest.fn(async () => undefined) }));
jest.mock("../AcaoEmLoteNoKanbanService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../libs/socket", () => ({ __esModule: true, getIO: () => ({ to: () => ({ emit: jest.fn() }) }) }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { ExcluirColunaViaApi } from "../ExcluirColunaViaApiService";
import { colunaPorNome } from "../ConfigurarFunilViaApiService";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import DeleteService from "../../TagServices/DeleteService";
import AcaoEmLoteNoKanbanService from "../AcaoEmLoteNoKanbanService";

const m = (x: unknown) => x as unknown as jest.Mock;
const COLUNAS: Record<string, { id: number; name: string }> = {
  reparo: { id: 496, name: "Reparo" },
  "em andamento": { id: 1364, name: "Em Andamento" }
};

beforeEach(() => {
  jest.clearAllMocks();
  m(colunaPorNome).mockImplementation(async (_c: number, _p: number, nome: string) => COLUNAS[nome.trim().toLowerCase()] || null);
  m(TicketTag.findAll).mockResolvedValue([]);
});

describe("excluir coluna pela API", () => {
  it("vazia: exclui pelo DeleteService da empresa da conexão, sem mover nada", async () => {
    const r = await ExcluirColunaViaApi({ whatsappId: 3, column: "reparo" });
    expect(DeleteService).toHaveBeenCalledWith(496, 21);
    expect(AcaoEmLoteNoKanbanService).not.toHaveBeenCalled();
    expect(r).toMatchObject({ coluna: { id: 496, name: "Reparo" }, cards: 0, destino: null });
  });

  it("tagId é conferido contra a empresa E o funil da conexão", async () => {
    m(Tag.findOne).mockResolvedValue(null);
    await expect(ExcluirColunaViaApi({ whatsappId: 3, tagId: 999 })).rejects.toMatchObject({ statusCode: 404 });
    expect(m(Tag.findOne).mock.calls[0][0]).toEqual({ where: { id: 999, companyId: 21, kanban: 1, pipelineId: 7 } });
    expect(DeleteService).not.toHaveBeenCalled();
  });

  it("sem coluna informada ou coluna de outro funil: 400/404 e nada é apagado", async () => {
    await expect(ExcluirColunaViaApi({ whatsappId: 3 })).rejects.toMatchObject({ statusCode: 400 });
    await expect(ExcluirColunaViaApi({ whatsappId: 3, column: "Não existe" })).rejects.toMatchObject({ statusCode: 404 });
    expect(DeleteService).not.toHaveBeenCalled();
  });

  it("com card e sem moveTo: 409, nada se move nem se apaga", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 10 }, { ticketId: 11 }]);
    await expect(ExcluirColunaViaApi({ whatsappId: 3, column: "Reparo" })).rejects.toMatchObject({ statusCode: 409 });
    expect(AcaoEmLoteNoKanbanService).not.toHaveBeenCalled();
    expect(DeleteService).not.toHaveBeenCalled();
  });

  it("com moveTo: os cards vão pelo lote (caminho do arrastar) e depois a coluna sai", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 10 }, { ticketId: 11 }]);
    m(AcaoEmLoteNoKanbanService).mockResolvedValue({ acao: "mover", pedidos: 2, ok: 2, semMudanca: 0, falhas: [] });
    const r = await ExcluirColunaViaApi({ whatsappId: 3, column: "Reparo", moveTo: "Em Andamento" });
    expect(AcaoEmLoteNoKanbanService).toHaveBeenCalledWith({ companyId: 21, actionUserId: null, acao: "mover", ticketIds: [10, 11], tagId: 1364 });
    expect(DeleteService).toHaveBeenCalledWith(496, 21);
    expect(r).toMatchObject({ destino: "Em Andamento", cards: 2 });
  });

  it("moveTo = raia padrão manda os cards para tagId nulo", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 10 }]);
    m(AcaoEmLoteNoKanbanService).mockResolvedValue({ acao: "mover", pedidos: 1, ok: 1, semMudanca: 0, falhas: [] });
    const r = await ExcluirColunaViaApi({ whatsappId: 3, column: "Reparo", moveTo: "em aberto" });
    expect(m(AcaoEmLoteNoKanbanService).mock.calls[0][0].tagId).toBeNull();
    expect(r.destino).toBe("Em aberto");
  });

  it("um card que não sai segura a coluna (409, DeleteService não roda)", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 10 }, { ticketId: 11 }]);
    m(AcaoEmLoteNoKanbanService).mockResolvedValue({ acao: "mover", pedidos: 2, ok: 1, semMudanca: 0, falhas: [{ ticketId: 11, motivo: "Atendimento não encontrado" }] });
    await expect(ExcluirColunaViaApi({ whatsappId: 3, column: "Reparo", moveTo: "Em Andamento" })).rejects.toMatchObject({ statusCode: 409 });
    expect(DeleteService).not.toHaveBeenCalled();
  });

  it("moveTo inexistente ou igual à própria coluna é recusado antes de mover", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ ticketId: 10 }]);
    await expect(ExcluirColunaViaApi({ whatsappId: 3, column: "Reparo", moveTo: "Lixo" })).rejects.toMatchObject({ statusCode: 404 });
    await expect(ExcluirColunaViaApi({ whatsappId: 3, column: "Reparo", moveTo: "Reparo" })).rejects.toMatchObject({ statusCode: 400 });
    expect(AcaoEmLoteNoKanbanService).not.toHaveBeenCalled();
    expect(DeleteService).not.toHaveBeenCalled();
  });
});
