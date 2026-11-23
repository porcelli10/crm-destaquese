jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../helpers/colunaDoCard", () => ({ colunaAtualDoCard: jest.fn() }));
jest.mock("../../../helpers/KanbanClosedColumn", () => ({ getClosedTagId: jest.fn() }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({ pipelineDoTicket: jest.fn() }));
jest.mock("../../TicketServices/SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ moved: true })
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../LancarVendaDaOsService", () => ({
  STATUS_QUE_VIRA_VENDA: "concluido",
  cardDaOs: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import MoverCardDaOsConcluidaService, { planejarCardDaOsConcluida } from "../MoverCardDaOsConcluidaService";
import Tag from "../../../models/Tag";
import { colunaAtualDoCard } from "../../../helpers/colunaDoCard";
import { getClosedTagId } from "../../../helpers/KanbanClosedColumn";
import { pipelineDoTicket } from "../../PipelineServices/ResolverPipelineService";
import SetTicketKanbanColumnService from "../../TicketServices/SetTicketKanbanColumnService";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";
import { cardDaOs } from "../LancarVendaDaOsService";

const mock = (fn: any) => fn as jest.Mock;
const os: any = { id: 9, ticketId: 300, contactId: 70 };

describe("MoverCardDaOsConcluidaService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mock(cardDaOs).mockResolvedValue({ id: 300, pipelineId: null });
    mock(colunaAtualDoCard).mockResolvedValue({ id: 1, name: "Agendado" });
    mock(getClosedTagId).mockResolvedValue(null);
    mock(pipelineDoTicket).mockResolvedValue(18);
    mock(Tag.findAll).mockResolvedValue([
      { id: 1, name: "Agendado", papel: null },
      { id: 213, name: "Serviço finalizado", papel: null }
    ]);
  });

  it("procura a coluna no funil DO CARD", async () => {
    const plano = await planejarCardDaOsConcluida(os, 23);
    expect(plano).toEqual({ ticketId: 300, tagId: 213, tagName: "Serviço finalizado" });
    expect(mock(Tag.findAll).mock.calls[0][0].where).toMatchObject({ companyId: 23, pipelineId: 18 });
  });

  it("card em Fechado fica em Fechado", async () => {
    mock(colunaAtualDoCard).mockResolvedValue({ id: 50, name: "Fechado" });
    expect(await planejarCardDaOsConcluida(os, 23)).toBeNull();
    // a coluna marcada no funil também segura, seja qual for o nome
    mock(colunaAtualDoCard).mockResolvedValue({ id: 916, name: "Pago" });
    mock(getClosedTagId).mockResolvedValue(916);
    expect(await planejarCardDaOsConcluida(os, 23)).toBeNull();
  });

  it("outra coluna de venda não segura: vai para Serviço finalizado", async () => {
    mock(colunaAtualDoCard).mockResolvedValue({ id: 70, name: "8 - PRONTO/ AGUARDANDO PAGAMENTO" });
    expect((await planejarCardDaOsConcluida(os, 23))?.tagId).toBe(213);
  });

  it("sem card, nada", async () => {
    mock(cardDaOs).mockResolvedValue(null);
    expect(await planejarCardDaOsConcluida(os, 23)).toBeNull();
  });

  it("move pela troca única de coluna e NÃO dispara a automação de entrada", async () => {
    const r = await MoverCardDaOsConcluidaService({ serviceOrder: os, companyId: 23, status: "concluido", userId: 5 });
    expect(r.movido).toBe(true);
    expect(SetTicketKanbanColumnService).toHaveBeenCalledWith({
      ticketId: 300, tagId: 213, companyId: 23, actionUserId: 5
    });
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  it("outro status não move", async () => {
    await MoverCardDaOsConcluidaService({ serviceOrder: os, companyId: 23, status: "aprovado" });
    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
  });
});
