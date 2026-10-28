/*
 * Gatilho "Atendimento aceito": roda as automações da coluna em que o card está,
 * ou as da raia "Em aberto" quando ele não tem coluna. Nunca rejeita — é chamado
 * sem `await` no meio do aceite.
 */
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: {} }));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  raiaDoFunil: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import RodarAutomacaoAoAceitarService from "../RodarAutomacaoAoAceitarService";
import TicketTag from "../../../models/TicketTag";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";
import { raiaDoFunil } from "../../PipelineServices/ResolverPipelineService";

const m = (fn: unknown) => fn as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe("RodarAutomacaoAoAceitarService", () => {
  it("card numa coluna roda as automações dela com o gatilho on_accept", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ tagId: 612 }]);
    await RodarAutomacaoAoAceitarService({ ticketId: 5, companyId: 9, pipelineId: 4, actionUserId: 42 });
    expect(RunEnterAutomationsService).toHaveBeenCalledWith({
      ticketId: 5,
      tagId: 612,
      companyId: 9,
      event: "on_accept",
      actionUserId: 42
    });
    expect(raiaDoFunil).not.toHaveBeenCalled();
  });

  it("aceito a partir do Suporte: roda as automações da ETIQUETA antes das da coluna (IBTECH 28/10)", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ tagId: 612 }]);
    await RodarAutomacaoAoAceitarService({
      ticketId: 5,
      companyId: 9,
      pipelineId: 4,
      actionUserId: 42,
      etiquetaDeSuporteId: 619
    });
    const chamadas = m(RunEnterAutomationsService).mock.calls.map(c => c[0]);
    expect(chamadas).toEqual([
      { ticketId: 5, tagId: 619, companyId: 9, event: "on_accept", actionUserId: 42 },
      { ticketId: 5, tagId: 612, companyId: 9, event: "on_accept", actionUserId: 42 }
    ]);
    expect(raiaDoFunil).not.toHaveBeenCalled();
  });

  it("aceito a partir do Suporte SEM coluna: etiqueta e depois a raia do funil", async () => {
    m(TicketTag.findAll).mockResolvedValue([]);
    m(raiaDoFunil).mockResolvedValue({ pipelineId: 4, nome: "Em aberto" });
    await RodarAutomacaoAoAceitarService({ ticketId: 5, companyId: 9, pipelineId: 4, etiquetaDeSuporteId: 619 });
    const chamadas = m(RunEnterAutomationsService).mock.calls.map(c => c[0]);
    expect(chamadas[0]).toEqual(expect.objectContaining({ tagId: 619, event: "on_accept" }));
    expect(chamadas[1]).toEqual(expect.objectContaining({ tagId: null, nomeDaRaia: "Em aberto", event: "on_accept" }));
  });

  it("sem a etiqueta nada muda: só a coluna", async () => {
    m(TicketTag.findAll).mockResolvedValue([{ tagId: 612 }]);
    await RodarAutomacaoAoAceitarService({ ticketId: 5, companyId: 9, pipelineId: 4, etiquetaDeSuporteId: null });
    expect(RunEnterAutomationsService).toHaveBeenCalledTimes(1);
    expect(RunEnterAutomationsService).toHaveBeenCalledWith(expect.objectContaining({ tagId: 612 }));
  });

  it("card sem coluna roda as automações da raia do funil", async () => {
    m(TicketTag.findAll).mockResolvedValue([]);
    m(raiaDoFunil).mockResolvedValue({ pipelineId: 4, nome: "Em aberto" });
    await RodarAutomacaoAoAceitarService({ ticketId: 5, companyId: 9, pipelineId: null });
    expect(RunEnterAutomationsService).toHaveBeenCalledWith(
      expect.objectContaining({ tagId: null, pipelineId: 4, nomeDaRaia: "Em aberto", event: "on_accept" })
    );
  });

  it("sem coluna e sem funil não roda nada", async () => {
    m(TicketTag.findAll).mockResolvedValue([]);
    m(raiaDoFunil).mockResolvedValue(null);
    await RodarAutomacaoAoAceitarService({ ticketId: 5, companyId: 9, pipelineId: null });
    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
  });

  it("nunca rejeita", async () => {
    m(TicketTag.findAll).mockRejectedValue(new Error("banco fora"));
    await expect(
      RodarAutomacaoAoAceitarService({ ticketId: 5, companyId: 9, pipelineId: 4 })
    ).resolves.toBeUndefined();
  });
});
