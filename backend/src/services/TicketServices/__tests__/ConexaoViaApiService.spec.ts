/*
 * API do botão "Recuperação de orçamento" (16/10/2026): pré-requisitos da conexão (template + webhook do agente,
 * sem vazar a URL com o secret), status dos templates e ativar/desativar automação SÓ da empresa da conexão.
 */
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/KanbanAutomation", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../AutomationWebhookServices/ListAutomationWebhooksService", () => ({ __esModule: true, webhooksParaAConexao: jest.fn() }));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({ __esModule: true, listOfficialTemplates: jest.fn() }));
jest.mock("../../IaSolutionServices/iaSolutionApi", () => ({ __esModule: true, listIaSolutionTemplates: jest.fn() }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import Whatsapp from "../../../models/Whatsapp";
import KanbanAutomation from "../../../models/KanbanAutomation";
import { webhooksParaAConexao } from "../../AutomationWebhookServices/ListAutomationWebhooksService";
import { listOfficialTemplates } from "../../WABAServices/whatsappOfficialApi";
import { InfoDaConexaoViaApi, ListarTemplatesViaApi, AtivarAutomacaoViaApi, aceitaTemplate } from "../ConexaoViaApiService";

const m = (x: unknown) => x as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  m(Whatsapp.findByPk).mockResolvedValue({ id: 79, companyId: 27, name: "Cell K", channel: "official", officialWabaId: "w1" });
});

it("aceita template: oficial com WABA ou iaSolution; resto não", () => {
  expect(aceitaTemplate({ channel: "official", officialWabaId: "w" })).toBe(true);
  expect(aceitaTemplate({ channel: "official", officialWabaId: null })).toBe(false);
  expect(aceitaTemplate({ channel: "iasolution" })).toBe(true);
  expect(aceitaTemplate({ channel: "whatsapp" })).toBe(false);
});

it("info: webhook do agente vira booleano (a URL tem o secret e não sai)", async () => {
  m(webhooksParaAConexao).mockResolvedValue([]);
  expect(await InfoDaConexaoViaApi(79)).toEqual({ whatsappId: 79, name: "Cell K", channel: "official", templates: true, webhookAgente: false });
  expect(webhooksParaAConexao).toHaveBeenCalledWith(27, 79);
  m(webhooksParaAConexao).mockResolvedValue([{ id: 39, url: "https://x/evento?secret=s" }]);
  const r = await InfoDaConexaoViaApi(79);
  expect(r.webhookAgente).toBe(true);
  expect(JSON.stringify(r)).not.toMatch(/secret/);
});

it("templates: status em maiúsculas e motivo da reprovação; conexão sem template é recusada", async () => {
  m(listOfficialTemplates).mockResolvedValue([{ name: "orcamento_followup_1", status: "approved", category: "UTILITY", language: "pt_BR" }, { name: "x", status: "REJECTED", rejected_reason: "PROMOTIONAL" }]);
  expect(await ListarTemplatesViaApi(79)).toEqual([
    { name: "orcamento_followup_1", status: "APPROVED", category: "UTILITY", language: "pt_BR", rejectedReason: null },
    { name: "x", status: "REJECTED", category: null, language: null, rejectedReason: "PROMOTIONAL" }
  ]);
  m(Whatsapp.findByPk).mockResolvedValueOnce({ id: 1, companyId: 27, channel: "whatsapp" });
  await expect(ListarTemplatesViaApi(1)).rejects.toMatchObject({ statusCode: 400 });
});

it("ativar/desativar: só automação da empresa da conexão; não regrava se já está no estado pedido", async () => {
  const update = jest.fn();
  m(KanbanAutomation.findOne).mockResolvedValue({ id: 5, name: "orcamento_enviado", active: true, update });
  expect(await AtivarAutomacaoViaApi(79, 5, false)).toEqual({ id: 5, name: "orcamento_enviado", active: false });
  expect(m(KanbanAutomation.findOne).mock.calls[0][0]).toEqual({ where: { id: 5, companyId: 27 } });
  expect(update).toHaveBeenCalledWith({ active: false });
  update.mockClear();
  await AtivarAutomacaoViaApi(79, 5, true);
  expect(update).not.toHaveBeenCalled();
  m(KanbanAutomation.findOne).mockResolvedValue(null);
  await expect(AtivarAutomacaoViaApi(79, 999, false)).rejects.toMatchObject({ statusCode: 404 });
});
