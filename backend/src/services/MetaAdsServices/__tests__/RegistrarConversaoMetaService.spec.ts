// O envio do SISTEMA (agendamento, venda) também aparece no histórico do card.
jest.mock("../../../models/MetaConversionLog", () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock("../../KanbanAutomationServices/RegistrarExecucaoService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/colunaDoCard", () => ({ __esModule: true, colunaAtualDoCard: jest.fn() }));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() } }));

import RegistrarConversaoMetaService from "../RegistrarConversaoMetaService";
import MetaConversionLog from "../../../models/MetaConversionLog";
import RegistrarExecucaoService from "../../KanbanAutomationServices/RegistrarExecucaoService";
import { colunaAtualDoCard } from "../../../helpers/colunaDoCard";

const mock = (fn: any) => fn as jest.Mock;
const base = {
  companyId: 1,
  ticketId: 45808,
  config: { id: 6, name: "Pixel Destaque-se", datasetId: "993" },
  eventName: "CompleteRegistration",
  eventId: "crm-lead-ticket-45808"
};

describe("RegistrarConversaoMetaService — histórico do card", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mock(colunaAtualDoCard).mockResolvedValue({ id: 272, name: "Agendado" });
  });

  it("agendamento enviado vira linha do sistema na coluna do card", async () => {
    await RegistrarConversaoMetaService({ ...base, origin: "agendamento" });
    expect(MetaConversionLog.create).toHaveBeenCalledTimes(1);
    expect(RegistrarExecucaoService).toHaveBeenCalledWith({
      ticketId: 45808,
      companyId: 1,
      automationId: null,
      tagId: 272,
      automationName: "Conversão para a Meta — agendamento",
      columnName: "Agendado",
      event: "system",
      acoes: [{ type: "meta_event", ok: true, motivo: "CompleteRegistration → Pixel Destaque-se" }]
    });
  });

  it("venda que a Meta recusou aparece como falha, com o motivo", async () => {
    await RegistrarConversaoMetaService({ ...base, eventName: "Purchase", origin: "venda", erro: "token vencido" });
    const args = mock(RegistrarExecucaoService).mock.calls[0][0];
    expect(args.automationName).toBe("Conversão para a Meta — venda");
    expect(args.acoes).toEqual([{ type: "meta_event", ok: false, motivo: "token vencido" }]);
  });

  it("card na raia (sem coluna) grava sem coluna", async () => {
    mock(colunaAtualDoCard).mockResolvedValue(null);
    await RegistrarConversaoMetaService({ ...base, origin: "agendamento" });
    expect(mock(RegistrarExecucaoService).mock.calls[0][0]).toMatchObject({ tagId: null, columnName: null });
  });

  it("envio por automação ou de teste NÃO duplica a linha (a automação já grava a dela)", async () => {
    await RegistrarConversaoMetaService({ ...base, origin: "automacao", automationId: 324 });
    await RegistrarConversaoMetaService({ ...base, origin: "teste", ticketId: null });
    expect(RegistrarExecucaoService).not.toHaveBeenCalled();
  });

  it("nunca lança: falha ao achar a coluna ou ao gravar o log não vira erro de envio", async () => {
    mock(MetaConversionLog.create).mockRejectedValue(new Error("banco fora"));
    mock(colunaAtualDoCard).mockRejectedValue(new Error("banco fora"));
    await expect(RegistrarConversaoMetaService({ ...base, origin: "agendamento" })).resolves.toBeUndefined();
  });
});
