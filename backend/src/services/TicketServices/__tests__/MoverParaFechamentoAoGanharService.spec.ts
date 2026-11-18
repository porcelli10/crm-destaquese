/*
 * Finalizar com motivo GANHO leva o card para a coluna de fechamento.
 *
 * O que se prova: só o ganho move; card que já está em coluna de fechamento
 * fica; a principal vence, e sem ela vale a primeira coluna de fechamento do
 * quadro; automação "ao entrar" só quando o card mudou de fato; e o serviço
 * nunca lança — falhar aqui não pode impedir a finalização.
 */
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { query: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TicketCloseReason", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../helpers/KanbanClosedColumn", () => ({
  getClosedTagId: jest.fn()
}));
jest.mock("../../../helpers/colunaDoCard", () => ({
  cardNaColunaDeFechamento: jest.fn()
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  pipelineDoTicket: jest.fn()
}));
jest.mock("../../ReportService/fechamentoPorOrigem", () => ({
  EH_COLUNA_DE_FECHAMENTO: () => "true"
}));
jest.mock("../SetTicketKanbanColumnService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../KanbanAutomationServices/RunEnterAutomationsService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import MoverParaFechamentoAoGanharService from "../MoverParaFechamentoAoGanharService";
import sequelize from "../../../database";
import Tag from "../../../models/Tag";
import TicketCloseReason from "../../../models/TicketCloseReason";
import { getClosedTagId } from "../../../helpers/KanbanClosedColumn";
import { cardNaColunaDeFechamento } from "../../../helpers/colunaDoCard";
import { pipelineDoTicket } from "../../PipelineServices/ResolverPipelineService";
import SetTicketKanbanColumnService from "../SetTicketKanbanColumnService";
import RunEnterAutomationsService from "../../KanbanAutomationServices/RunEnterAutomationsService";
import { logger } from "../../../utils/logger";

const m = (fn: any) => fn as jest.Mock;

const COMPANY = 69;
const ticket = { id: 500, pipelineId: 4, closeReasonId: 7 };
const FINALIZADO = { id: 68, name: "5 - FINALIZADO" };

const rodar = (t: any = ticket) =>
  MoverParaFechamentoAoGanharService({ ticket: t, companyId: COMPANY, actionUserId: 9 });

describe("MoverParaFechamentoAoGanharService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(TicketCloseReason.findOne).mockResolvedValue({ id: 7, outcome: "ganho" });
    m(cardNaColunaDeFechamento).mockResolvedValue(false);
    m(getClosedTagId).mockResolvedValue(FINALIZADO.id);
    m(Tag.findOne).mockResolvedValue(FINALIZADO);
    m(SetTicketKanbanColumnService).mockResolvedValue({ moved: true });
  });

  it("ganho fora da coluna de fechamento: vai para a principal, com quem finalizou como autor", async () => {
    const r = await rodar();

    expect(SetTicketKanbanColumnService).toHaveBeenCalledWith({
      ticketId: 500,
      tagId: 68,
      companyId: COMPANY,
      actionUserId: 9
    });
    expect(RunEnterAutomationsService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 500, tagId: 68, event: "on_enter" })
    );
    expect(r.movedToColumn).toEqual({ id: 68, name: "5 - FINALIZADO" });
  });

  it.each(["perda", "neutro"])("motivo de %s não move o card", async outcome => {
    m(TicketCloseReason.findOne).mockResolvedValue({ id: 7, outcome });

    const r = await rodar();

    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(r.movedToColumn).toBeNull();
  });

  it("sem motivo (fechamento automático) não move nem consulta nada", async () => {
    const r = await rodar({ id: 500, pipelineId: 4, closeReasonId: null });

    expect(TicketCloseReason.findOne).not.toHaveBeenCalled();
    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(r.movedToColumn).toBeNull();
  });

  it.each(["perda", null])("forcar (caixa marcada) move com motivo %s, sem olhar o motivo", async outcome => {
    m(TicketCloseReason.findOne).mockResolvedValue(outcome ? { id: 7, outcome } : null);

    const r = await MoverParaFechamentoAoGanharService({
      ticket: { id: 500, pipelineId: 4, closeReasonId: outcome ? 7 : null },
      companyId: COMPANY,
      actionUserId: 9,
      forcar: true
    });

    expect(TicketCloseReason.findOne).not.toHaveBeenCalled();
    expect(SetTicketKanbanColumnService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 500, tagId: 68 })
    );
    expect(r.movedToColumn).toEqual({ id: 68, name: "5 - FINALIZADO" });
  });

  it("o motivo é buscado DENTRO da empresa", async () => {
    await rodar();

    expect(m(TicketCloseReason.findOne).mock.calls[0][0].where).toEqual({ id: 7, companyId: COMPANY });
  });

  it("card que já está numa coluna de fechamento fica onde está", async () => {
    m(cardNaColunaDeFechamento).mockResolvedValue(true);

    const r = await rodar();

    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(r.movedToColumn).toBeNull();
  });

  it("funil sem principal: vai para a primeira coluna de fechamento do quadro", async () => {
    m(getClosedTagId).mockResolvedValue(null);
    m(pipelineDoTicket).mockResolvedValue(4);
    m(sequelize.query).mockResolvedValue([{ id: 625 }]);
    m(Tag.findOne).mockResolvedValue({ id: 625, name: "Fechado" });

    const r = await rodar();

    expect(m(sequelize.query).mock.calls[0][1].replacements).toEqual({ companyId: COMPANY, pipelineId: 4 });
    expect(SetTicketKanbanColumnService).toHaveBeenCalledWith(expect.objectContaining({ tagId: 625 }));
    expect(r.movedToColumn).toEqual({ id: 625, name: "Fechado" });
  });

  it("funil sem nenhuma coluna de fechamento: não move", async () => {
    m(getClosedTagId).mockResolvedValue(null);
    m(pipelineDoTicket).mockResolvedValue(4);
    m(sequelize.query).mockResolvedValue([]);

    const r = await rodar();

    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(r.movedToColumn).toBeNull();
  });

  it("coluna principal apagada: o card fica onde está", async () => {
    m(Tag.findOne).mockResolvedValue(null);

    const r = await rodar();

    expect(SetTicketKanbanColumnService).not.toHaveBeenCalled();
    expect(r.movedToColumn).toBeNull();
  });

  it("sem mudança de coluna de fato, as automações não rodam de novo", async () => {
    m(SetTicketKanbanColumnService).mockResolvedValue({ moved: false });

    const r = await rodar();

    expect(RunEnterAutomationsService).not.toHaveBeenCalled();
    expect(r.movedToColumn).toBeNull();
  });

  it("nunca lança: falha ao mover vira log e a finalização segue", async () => {
    m(SetTicketKanbanColumnService).mockRejectedValue(new Error("banco fora"));

    await expect(rodar()).resolves.toEqual({ movedToColumn: null });
    expect(logger.error).toHaveBeenCalled();
  });
});
