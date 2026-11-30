/*
 * Troca de template num funil pela API (30/11/2026). O que se protege: só funil da empresa da conexão; só template
 * APROVADO; lista da Meta fora do ar = recusa (escrita não adivinha); só passos com o template antigo mudam; idioma do novo.
 */
jest.mock("../EnviarParaSuporteService", () => ({ __esModule: true, default: jest.fn(), etiquetaDeSuporteDaEmpresa: jest.fn() }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/MessageFunnel", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/MessageFunnelStep", () => ({ __esModule: true, default: { update: jest.fn() } }));
jest.mock("../ConexaoViaApiService", () => ({ __esModule: true, ListarTemplatesViaApi: jest.fn() }));
jest.mock("../../MessageFunnelServices/SalvarFunilService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../MessageFunnelServices/ListarFunisService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TagServices/CreateService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../KanbanAutomationServices/ExecutarRetroativamenteService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({ __esModule: true, pipelineDaConexao: jest.fn(), garantirPipelinePadrao: jest.fn() }));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({ __esModule: true, createOfficialTemplate: jest.fn(), listOfficialTemplates: jest.fn() }));
jest.mock("../../IaSolutionServices/iaSolutionApi", () => ({ __esModule: true, createIaSolutionTemplate: jest.fn() }));
jest.mock("../../KanbanServices/posicionarColuna", () => ({ __esModule: true, posicionarColunaDepois: jest.fn() }));
jest.mock("../../KanbanServices/ApplyKanbanTemplateService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../libs/socket", () => ({ __esModule: true, getIO: () => ({ to: () => ({ emit: jest.fn() }) }) }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { TrocarTemplateDoFunilViaApi } from "../ConfigurarFunilViaApiService";
import Whatsapp from "../../../models/Whatsapp";
import MessageFunnel from "../../../models/MessageFunnel";
import MessageFunnelStep from "../../../models/MessageFunnelStep";
import { ListarTemplatesViaApi } from "../ConexaoViaApiService";
import AppError from "../../../errors/AppError";

const m = (x: unknown) => x as unknown as jest.Mock;
const pedido = { whatsappId: 3, funnelId: 38, from: "nao_compareceu", to: "cb_visita_faltou" };

beforeEach(() => {
  jest.clearAllMocks();
  m(Whatsapp.findByPk).mockResolvedValue({ id: 3, companyId: 42, channel: "official", officialWabaId: "w" });
  m(MessageFunnel.findOne).mockResolvedValue({ id: 38, name: "Não compareceu" });
  m(ListarTemplatesViaApi).mockResolvedValue([
    { name: "cb_visita_faltou", status: "APPROVED", category: "UTILITY", language: "pt_BR" },
    { name: "cb_pendente", status: "PENDING", category: "UTILITY", language: "pt_BR" }
  ]);
  m(MessageFunnelStep.update).mockResolvedValue([2]);
});

it("troca só os passos com o template antigo, no funil da empresa, com o idioma do novo", async () => {
  const r = await TrocarTemplateDoFunilViaApi(pedido);
  expect(MessageFunnel.findOne).toHaveBeenCalledWith({ where: { id: 38, companyId: 42 } });
  expect(MessageFunnelStep.update).toHaveBeenCalledWith(
    { templateName: "cb_visita_faltou", templateLanguage: "pt_BR" },
    { where: { funnelId: 38, templateName: "nao_compareceu" } }
  );
  expect(r).toMatchObject({ trocados: 2, category: "UTILITY" });
});

it("funil de outra empresa → 404, nada muda", async () => {
  m(MessageFunnel.findOne).mockResolvedValue(null);
  await expect(TrocarTemplateDoFunilViaApi(pedido)).rejects.toMatchObject({ statusCode: 404 });
  expect(MessageFunnelStep.update).not.toHaveBeenCalled();
});

it("template PENDING ou inexistente → recusa", async () => {
  await expect(TrocarTemplateDoFunilViaApi({ ...pedido, to: "cb_pendente" })).rejects.toMatchObject({ statusCode: 400 });
  await expect(TrocarTemplateDoFunilViaApi({ ...pedido, to: "nao_existe" })).rejects.toMatchObject({ statusCode: 404 });
  expect(MessageFunnelStep.update).not.toHaveBeenCalled();
});

it("lista da Meta fora do ar → 502; AppError da conexão passa como veio", async () => {
  m(ListarTemplatesViaApi).mockRejectedValueOnce(new Error("timeout"));
  await expect(TrocarTemplateDoFunilViaApi(pedido)).rejects.toMatchObject({ statusCode: 502 });
  m(ListarTemplatesViaApi).mockRejectedValueOnce(new AppError("Esta conexão não tem templates (precisa ser oficial)", 400));
  await expect(TrocarTemplateDoFunilViaApi(pedido)).rejects.toMatchObject({ statusCode: 400 });
  expect(MessageFunnelStep.update).not.toHaveBeenCalled();
});

it("entrada inválida → 400", async () => {
  await expect(TrocarTemplateDoFunilViaApi({ ...pedido, funnelId: 0 })).rejects.toMatchObject({ statusCode: 400 });
  await expect(TrocarTemplateDoFunilViaApi({ ...pedido, to: "nao_compareceu" })).rejects.toMatchObject({ statusCode: 400 });
  await expect(TrocarTemplateDoFunilViaApi({ ...pedido, from: "" })).rejects.toMatchObject({ statusCode: 400 });
});
