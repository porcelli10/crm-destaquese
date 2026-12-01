/*
 * Configuração do CRM pela API (01/12/2026). O que se protege: só a empresa da conexão; texto só em ação "message";
 * automação com 2+ mensagens exige o índice; volta automática nos limites do job; etiqueta não duplica; cada escrita devolve o ANTES.
 */
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findAll: jest.fn(), findOne: jest.fn(), create: jest.fn() } }));
jest.mock("../../../models/KanbanAutomation", () => ({ __esModule: true, default: { findAll: jest.fn(), findOne: jest.fn() } }));
jest.mock("../../SettingServices/UpdateSettingService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../DespausarAgenteInativoService", () => ({
  __esModule: true, CHAVE_DESPAUSAR: "despausarAgenteInativo", CHAVE_HORAS: "despausarAgenteHoras",
  CHAVE_MINUTOS: "despausarAgenteMinutos", MINUTOS_MINIMO: 5, MINUTOS_MAXIMO: 10080
}));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import {
  mensagensDaAutomacao, voltaAutomaticaDe, VoltaAutomaticaViaApi, TextoAutomacaoViaApi, EtiquetaViaApi, MensagensConexaoViaApi
} from "../ConfigCrmViaApiService";
import Whatsapp from "../../../models/Whatsapp";
import Setting from "../../../models/Setting";
import Tag from "../../../models/Tag";
import KanbanAutomation from "../../../models/KanbanAutomation";
import UpdateSettingService from "../../SettingServices/UpdateSettingService";
import AppError from "../../../errors/AppError";

const m = (x: unknown) => x as unknown as jest.Mock;
const conexao = { id: 3, companyId: 42, name: "Loja", complationMessage: "Obrigado!", farewellMessage: "", outOfHoursMessage: "", update: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  m(Whatsapp.findByPk).mockResolvedValue(conexao);
  m(Setting.findAll).mockResolvedValue([]);
  m(KanbanAutomation.findAll).mockResolvedValue([]);
  m(Tag.findAll).mockResolvedValue([]);
});

it("lê só as mensagens de texto das ações", () => {
  expect(mensagensDaAutomacao(JSON.stringify([{ type: "delay", seconds: 60 }, { type: "message", body: "Oi" }, { type: "template", templateName: "x" }])))
    .toEqual([{ indice: 1, body: "Oi" }]);
  expect(mensagensDaAutomacao("lixo")).toEqual([]);
});

it("volta automática como o job lê: minutos fora do limite não valem", () => {
  expect(voltaAutomaticaDe({ despausarAgenteInativo: "enabled", despausarAgenteHoras: "3", despausarAgenteMinutos: "2" }))
    .toEqual({ ativo: true, minutos: null, horas: 3 });
});

it("volta automática: horas limpam os minutos; fora do limite = 400", async () => {
  await VoltaAutomaticaViaApi(3, { ativo: true, horas: 1 });
  expect(UpdateSettingService).toHaveBeenCalledWith({ companyId: 42, key: "despausarAgenteInativo", value: "enabled" });
  expect(UpdateSettingService).toHaveBeenCalledWith({ companyId: 42, key: "despausarAgenteHoras", value: "1" });
  expect(UpdateSettingService).toHaveBeenCalledWith({ companyId: 42, key: "despausarAgenteMinutos", value: "" });
  await expect(VoltaAutomaticaViaApi(3, { horas: 500 })).rejects.toBeInstanceOf(AppError);
  await expect(VoltaAutomaticaViaApi(3, {})).rejects.toBeInstanceOf(AppError);
});

it("texto da automação: só da empresa, só ação message, índice obrigatório com 2+", async () => {
  const update = jest.fn();
  m(KanbanAutomation.findOne).mockResolvedValue({ id: 9, name: "Orçamento", actions: JSON.stringify([{ type: "message", body: "Ficou bom?" }]), update });
  const r = await TextoAutomacaoViaApi(3, { id: 9, body: "E aí, conseguiu ver o orçamento?" });
  expect(KanbanAutomation.findOne).toHaveBeenCalledWith({ where: { id: 9, companyId: 42 } });
  expect(r).toMatchObject({ antes: "Ficou bom?", depois: "E aí, conseguiu ver o orçamento?", indice: 0 });
  expect(JSON.parse(update.mock.calls[0][0].actions)[0].body).toBe("E aí, conseguiu ver o orçamento?");

  m(KanbanAutomation.findOne).mockResolvedValue({ id: 9, name: "x", actions: JSON.stringify([{ type: "message", body: "a" }, { type: "message", body: "b" }]), update });
  await expect(TextoAutomacaoViaApi(3, { id: 9, body: "c" })).rejects.toBeInstanceOf(AppError);
  m(KanbanAutomation.findOne).mockResolvedValue(null);
  await expect(TextoAutomacaoViaApi(3, { id: 9, body: "c" })).rejects.toBeInstanceOf(AppError);
});

it("etiqueta: ajusta a que existe (sem duplicar) e cria a que falta", async () => {
  const update = jest.fn();
  m(Tag.findOne).mockResolvedValue({ id: 5, name: "IA Desligada", color: "#000000", manterAgentePausado: false, update });
  const r = await EtiquetaViaApi(3, { name: "ia desligada", manterAgentePausado: true });
  expect(r.criada).toBe(false);
  expect(update).toHaveBeenCalledWith({ manterAgentePausado: true });
  expect(Tag.create).not.toHaveBeenCalled();

  m(Tag.findOne).mockResolvedValue(null);
  m(Tag.create).mockResolvedValue({ id: 6, color: "#5C59A0" });
  const r2 = await EtiquetaViaApi(3, { name: "Lead desqualificado" });
  expect(Tag.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Lead desqualificado", companyId: 42, kanban: 0, manterAgentePausado: false }));
  expect(r2.criada).toBe(true);
});

it("mensagens da conexão: devolve o antes e só aceita os campos permitidos", async () => {
  const r = await MensagensConexaoViaApi(3, { complationMessage: "Valeu pela confiança!" });
  expect(r).toEqual({ antes: { complationMessage: "Obrigado!" }, depois: { complationMessage: "Valeu pela confiança!" } });
  await expect(MensagensConexaoViaApi(3, { greetingMessage: "oi" })).rejects.toBeInstanceOf(AppError);
});
