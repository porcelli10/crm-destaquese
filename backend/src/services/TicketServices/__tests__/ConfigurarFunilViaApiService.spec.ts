/*
 * ESCRITA no funil pela API externa (bloco 3). O que se protege: o nome do template vira o que a Meta aceita; o corpo
 * com variáveis exige exemplos sequenciais; rodapé/botões respeitam os limites do painel; a automação recusa gatilho
 * e ação desconhecidos, exige coluna da EMPRESA, resolve move_column por nome e valida template aprovado no oficial;
 * a coluna nova vai para o FIM do quadro e não duplica nome.
 */
// O serviço passou a importar o EnviarParaSuporteService (2026-10-17), que puxa
// UpdateTicketService → config/auth (lança sem JWT_SECRET). Mock só do módulo;
// a função usada aqui é a `etiquetaDeSuporteDaEmpresa`.
jest.mock("../EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn(),
  etiquetaDeSuporteDaEmpresa: jest.fn(async () => ({ id: 7, name: "Suporte", kanban: 0 }))
}));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/Pipeline", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findOne: jest.fn(), findAll: jest.fn() } }));
jest.mock("../../../models/KanbanAutomation", () => ({ __esModule: true, default: { create: jest.fn() } }));
jest.mock("../../../models/MessageFunnel", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../MessageFunnelServices/SalvarFunilService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../MessageFunnelServices/ListarFunisService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TagServices/CreateService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../KanbanAutomationServices/ExecutarRetroativamenteService", () => ({ __esModule: true, default: jest.fn(async () => ({})) }));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({ __esModule: true, pipelineDaConexao: jest.fn(async () => 7), garantirPipelinePadrao: jest.fn(async () => ({ id: 88, name: "Principal" })) }));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({ __esModule: true, createOfficialTemplate: jest.fn(), listOfficialTemplates: jest.fn() }));
jest.mock("../../IaSolutionServices/iaSolutionApi", () => ({ __esModule: true, createIaSolutionTemplate: jest.fn() }));
jest.mock("../../KanbanServices/posicionarColuna", () => ({ __esModule: true, posicionarColunaDepois: jest.fn(async () => 3) }));
jest.mock("../../KanbanServices/ApplyKanbanTemplateService", () => ({ __esModule: true, default: jest.fn(async () => ({ template: { id: "assistencia-tecnica", name: "Assistência técnica" }, criadas: [{ id: 1, name: "Agendado" }], puladas: [], automacoesCriadas: ["pronto_retirada"], automacoesPuladas: [], templatesCriados: [], templatesPulados: [], templatesPendentes: [] })) }));
jest.mock("../../../libs/socket", () => ({ __esModule: true, getIO: () => ({ to: () => ({ emit: jest.fn() }) }) }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { CriarColunaViaApi, CriarAutomacaoViaApi, CriarTemplateViaApi, CriarFunilMensagensViaApi, ListarFunisMensagensViaApi, AplicarModeloViaApi, montarComponentes, nomeDeTemplate } from "../ConfigurarFunilViaApiService";
import ListarFunisService from "../../MessageFunnelServices/ListarFunisService";
import ApplyKanbanTemplateService from "../../KanbanServices/ApplyKanbanTemplateService";
import MessageFunnel from "../../../models/MessageFunnel";
import SalvarFunilService from "../../MessageFunnelServices/SalvarFunilService";
import Whatsapp from "../../../models/Whatsapp";
import Pipeline from "../../../models/Pipeline";
import Tag from "../../../models/Tag";
import KanbanAutomation from "../../../models/KanbanAutomation";
import CreateService from "../../TagServices/CreateService";
import ExecutarRetroativamenteService from "../../KanbanAutomationServices/ExecutarRetroativamenteService";
import { createOfficialTemplate, listOfficialTemplates } from "../../WABAServices/whatsappOfficialApi";
import { posicionarColunaDepois } from "../../KanbanServices/posicionarColuna";
import { pipelineDaConexao, garantirPipelinePadrao } from "../../PipelineServices/ResolverPipelineService";

const m = (x: unknown) => x as unknown as jest.Mock;

beforeEach(() => {
  m(Whatsapp.findByPk).mockResolvedValue({ id: 3, companyId: 21, channel: "official", officialWabaId: "waba1" });
  m(Pipeline.findOne).mockResolvedValue({ id: 7, name: "Principal" });
});

describe("template", () => {
  it("nome vira minúsculas/underscore e componentes seguem o formato da Meta", async () => {
    expect(nomeDeTemplate("Lembrete 24h — Agendamento!")).toBe("lembrete_24h_agendamento");
    const c = montarComponentes({ header: "Olá", body: "Oi {{1}}, seu horário é {{2}}.", footer: "Destaque-se", buttons: ["Confirmar", "Remarcar"], bodyExamples: ["Igor", "10h"] });
    expect(c.map(x => x.type)).toEqual(["HEADER", "BODY", "FOOTER", "BUTTONS"]);
    expect(c[1].example.body_text).toEqual([["Igor", "10h"]]);
    expect(c[3].buttons).toEqual([{ type: "QUICK_REPLY", text: "Confirmar" }, { type: "QUICK_REPLY", text: "Remarcar" }]);
  });

  it("recusa colchetes, variável sem exemplo, variável fora de ordem, rodapé longo, 4 botões e botão repetido", () => {
    expect(() => montarComponentes({ body: "Oi [nome]" })).toThrow(/colchetes/);
    expect(() => montarComponentes({ body: "Oi {{1}}" })).toThrow(/bodyExamples/);
    expect(() => montarComponentes({ body: "Oi {{2}}", bodyExamples: ["a", "b"] })).toThrow(/sequenciais/);
    expect(() => montarComponentes({ body: "x", footer: "f".repeat(61) })).toThrow(/Rodapé/);
    expect(() => montarComponentes({ body: "x", buttons: ["a", "b", "c", "d"] })).toThrow(/3 botões/);
    expect(() => montarComponentes({ body: "x", buttons: ["Sim", "sim"] })).toThrow(/repetidos/);
  });

  it("cria no canal oficial e devolve PENDING; conexão sem WABA é recusada", async () => {
    m(createOfficialTemplate).mockResolvedValue({ id: "t1", status: "PENDING" });
    const r = await CriarTemplateViaApi({ whatsappId: 3, name: "Pós Venda", body: "Tudo certo?" });
    expect(r).toMatchObject({ name: "pos_venda", category: "UTILITY", language: "pt_BR", status: "PENDING" });
    m(Whatsapp.findByPk).mockResolvedValueOnce({ id: 3, companyId: 21, channel: "official", officialWabaId: null });
    await expect(CriarTemplateViaApi({ whatsappId: 3, name: "x_y_z", body: "oi" })).rejects.toMatchObject({ statusCode: 400 });
  });
});

describe("automação", () => {
  beforeEach(() => {
    m(Tag.findOne).mockImplementation(async (q: any) => {
      const nome = q?.where?.name?.[Object.getOwnPropertySymbols(q.where.name)[0]];
      if (nome === "Agendado") return { id: 40, name: "Agendado" };
      if (nome === "Suporte") return { id: 41, name: "Suporte" };
      if (q?.where?.id === 40) return { id: 40, name: "Agendado" };
      return null;
    });
    m(KanbanAutomation.create).mockImplementation(async (v: any) => ({ id: 99, ...v }));
    m(listOfficialTemplates).mockResolvedValue([{ name: "lembrete_24h", status: "APPROVED" }, { name: "rascunho", status: "PENDING" }]);
  });

  it("cria com template aprovado + move_column por nome, settings respeita horário, retroativo em segundo plano", async () => {
    const r = await CriarAutomacaoViaApi({ whatsappId: 3, name: "Lembrete", column: "Agendado", triggers: [{ type: "on_enter" }], actions: [{ type: "template", templateName: "lembrete_24h" }, { type: "move_column", targetColumn: "Suporte" }], retroactive: true });
    expect(r.column).toEqual({ id: 40, name: "Agendado" });
    expect(r.actions).toEqual([{ type: "template", templateName: "lembrete_24h", languageCode: "pt_BR" }, { type: "move_column", targetTagId: 41 }]);
    const criado = m(KanbanAutomation.create).mock.calls[0][0];
    expect(JSON.parse(criado.settings)).toEqual({ respectBusinessHours: true });
    expect(criado.tagId).toBe(40);
    expect(criado.active).toBe(true);
    expect(criado.alertaValidoDesde).toBeInstanceOf(Date);
    expect(r.retroativo).toBe("iniciado em segundo plano");
    expect(ExecutarRetroativamenteService).toHaveBeenCalledWith({ automationId: 99, companyId: 21, actionUserId: null });
  });

  // 26/11: a API guardava só nome e idioma; a automação criada por ela com template de {{1}} era recusada pela Meta (132000).
  it("leva as variáveis do template para a ação (objeto ou texto) e recusa mapa malformado", async () => {
    const base = { whatsappId: 3, name: "Confirmação", column: "Agendado", triggers: [{ type: "on_enter" }] };
    const mapa = { "1": { origem: "contato", campo: "primeiroNome", padrao: "tudo bem" }, "2": { origem: "card", campo: "Data de agendamento" } };
    const r = await CriarAutomacaoViaApi({ ...base, actions: [{ type: "template", templateName: "lembrete_24h", templateVariables: mapa }] });
    expect(r.actions).toEqual([{ type: "template", templateName: "lembrete_24h", languageCode: "pt_BR", templateVariables: mapa }]);
    expect(JSON.parse(m(KanbanAutomation.create).mock.calls[0][0].actions)[0].templateVariables).toEqual(mapa);
    const texto = await CriarAutomacaoViaApi({ ...base, actions: [{ type: "template", templateName: "lembrete_24h", templateVariables: JSON.stringify(mapa) }] });
    expect(texto.actions[0].templateVariables).toEqual(mapa);
    const acao = (templateVariables: unknown) => CriarAutomacaoViaApi({ ...base, actions: [{ type: "template", templateName: "lembrete_24h", templateVariables }] });
    await expect(acao({ nome: { origem: "fixo", valor: "x" } })).rejects.toMatchObject({ message: expect.stringMatching(/número da variável/) });
    await expect(acao({ "1": { origem: "planilha", campo: "x" } })).rejects.toMatchObject({ message: expect.stringMatching(/fixo, contato ou card/) });
    await expect(acao({ "1": { origem: "card" } })).rejects.toMatchObject({ message: expect.stringMatching(/precisa de "campo"/) });
    await expect(acao({ "1": { origem: "fixo", valor: " " } })).rejects.toMatchObject({ message: expect.stringMatching(/precisa de "valor"/) });
  });

  it("recusa template não aprovado, coluna inexistente, gatilho/ação desconhecidos e idle sem minutos", async () => {
    const base = { whatsappId: 3, name: "x y z", column: "Agendado" };
    await expect(CriarAutomacaoViaApi({ ...base, triggers: [{ type: "on_enter" }], actions: [{ type: "template", templateName: "rascunho" }] })).rejects.toMatchObject({ message: expect.stringMatching(/não está APROVADO/) });
    await expect(CriarAutomacaoViaApi({ ...base, column: "Inexistente", triggers: [{ type: "on_enter" }], actions: [{ type: "message", body: "oi" }] })).rejects.toMatchObject({ message: expect.stringMatching(/não existe no funil/) });
    await expect(CriarAutomacaoViaApi({ ...base, triggers: [{ type: "message_received" }], actions: [{ type: "message", body: "oi" }] })).rejects.toMatchObject({ message: expect.stringMatching(/Gatilho desconhecido/) });
    await expect(CriarAutomacaoViaApi({ ...base, triggers: [{ type: "on_enter" }], actions: [{ type: "fly" }] })).rejects.toMatchObject({ message: expect.stringMatching(/Ação desconhecida/) });
    await expect(CriarAutomacaoViaApi({ ...base, triggers: [{ type: "idle_column" }], actions: [{ type: "message", body: "oi" }] })).rejects.toMatchObject({ message: expect.stringMatching(/minutes/) });
  });

  it("sem coluna = raia do funil (pipelineId gravado, tagId nulo)", async () => {
    await CriarAutomacaoViaApi({ whatsappId: 3, name: "Boas-vindas", triggers: [{ type: "on_enter" }], actions: [{ type: "message", body: "oi" }] });
    const criado = m(KanbanAutomation.create).mock.calls.at(-1)![0];
    expect(criado.tagId).toBeNull();
    expect(criado.pipelineId).toBe(7);
  });
});

describe("coluna", () => {
  it("nova vai para o fim do quadro; nome existente não duplica", async () => {
    m(Tag.findOne).mockResolvedValueOnce(null);
    const update = jest.fn();
    m(CreateService).mockResolvedValue({ id: 50, name: "Impressão", update });
    m(Tag.findAll).mockResolvedValue([{ id: 1, position: 0 }, { id: 2, position: 4 }, { id: 50, position: 0 }]);
    const r = await CriarColunaViaApi({ whatsappId: 3, name: "Impressão", holdsAgent: true });
    expect(r.jaExistia).toBe(false);
    expect(update).toHaveBeenCalledWith({ position: 5, manterAgentePausado: true });
    m(Tag.findOne).mockResolvedValueOnce({ id: 50, name: "Impressão" });
    expect((await CriarColunaViaApi({ whatsappId: 3, name: "impressão" })).jaExistia).toBe(true);
    await expect(CriarColunaViaApi({ whatsappId: 3, name: "ab" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("after: reposiciona a coluna que JÁ existe logo depois da vizinha (é como se reordena pela API)", async () => {
    m(posicionarColunaDepois).mockClear();
    m(Tag.findOne)
      .mockResolvedValueOnce({ id: 30, name: "Vai sem agendar" }) // after
      .mockResolvedValueOnce({ id: 60, name: "Orçamento enviado" }); // a coluna
    const r = await CriarColunaViaApi({ whatsappId: 3, name: "Orçamento enviado", after: "Vai sem agendar" });
    expect(r).toMatchObject({ jaExistia: true, afterEncontrada: true });
    expect(posicionarColunaDepois).toHaveBeenCalledWith(21, 7, 60, 30);
    expect((r.tag as any).position).toBe(3);
  });

  it("after inexistente não derruba: coluna nova vai pro fim e a resposta avisa", async () => {
    m(posicionarColunaDepois).mockClear();
    m(Tag.findOne).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const update = jest.fn();
    m(CreateService).mockResolvedValue({ id: 61, name: "Recuperar orçamento", update });
    m(Tag.findAll).mockResolvedValue([{ id: 1, position: 2 }, { id: 61, position: 0 }]);
    const r = await CriarColunaViaApi({ whatsappId: 3, name: "Recuperar orçamento", after: "Não existe" });
    expect(r).toMatchObject({ jaExistia: false, afterEncontrada: false });
    expect(update).toHaveBeenCalledWith({ position: 3 });
    expect(posicionarColunaDepois).not.toHaveBeenCalled();
  });
});

describe("funil de mensagens", () => {
  const passos = [
    { delayMinutes: 60, body: "Ficou bom pra você?" },
    { delayMinutes: 1440, templateName: "orcamento_followup_1" }
  ];
  beforeEach(() => {
    m(MessageFunnel.findOne).mockReset();
    m(SalvarFunilService).mockReset();
  });

  it("é idempotente por nome: funil existente não é regravado", async () => {
    m(MessageFunnel.findOne).mockResolvedValue({ id: 9, name: "Follow-up de orçamento" });
    const r = await CriarFunilMensagensViaApi({ whatsappId: 3, name: "Follow-up de orçamento", steps: passos });
    expect(r.jaExistia).toBe(true);
    expect(SalvarFunilService).not.toHaveBeenCalled();
  });

  it("recusa template que não está APROVADO no oficial", async () => {
    m(MessageFunnel.findOne).mockResolvedValue(null);
    m(listOfficialTemplates).mockResolvedValue([{ name: "orcamento_followup_1", status: "PENDING" }]);
    await expect(CriarFunilMensagensViaApi({ whatsappId: 3, name: "Follow-up de orçamento", steps: passos })).rejects.toMatchObject({ message: expect.stringMatching(/não APROVADO/) });
    expect(SalvarFunilService).not.toHaveBeenCalled();
  });

  it("cria com os passos e para quando o lead responde", async () => {
    m(MessageFunnel.findOne).mockResolvedValue(null);
    m(listOfficialTemplates).mockResolvedValue([{ name: "orcamento_followup_1", status: "APPROVED" }]);
    m(SalvarFunilService).mockResolvedValue({ id: 11, name: "Follow-up de orçamento" });
    const r = await CriarFunilMensagensViaApi({ whatsappId: 3, name: "Follow-up de orçamento", steps: passos });
    expect(r.jaExistia).toBe(false);
    const arg = m(SalvarFunilService).mock.calls[0][0];
    expect(arg.companyId).toBe(21);
    expect(arg.stopOnReply).toBe(true);
    expect(arg.passos[1]).toMatchObject({ templateName: "orcamento_followup_1", templateLanguage: "pt_BR", channel: "whatsapp" });
  });

  // 25/11: sem o mapa, template com {{1}} saía sem parâmetro e a Meta recusava (132000) dias depois, sem aviso.
  it("leva as variáveis do template para o passo; passo de texto não guarda mapa", async () => {
    m(MessageFunnel.findOne).mockResolvedValue(null);
    m(listOfficialTemplates).mockResolvedValue([{ name: "orcamento_followup_1", status: "APPROVED" }]);
    m(SalvarFunilService).mockResolvedValue({ id: 12, name: "Reagendar" });
    const mapa = { "1": { origem: "contato", campo: "primeiroNome", padrao: "tudo bem" } };
    await CriarFunilMensagensViaApi({ whatsappId: 3, name: "Reagendar", steps: [
      { delayMinutes: 0, body: "Oi", templateVariables: mapa },
      { delayMinutes: 1440, templateName: "orcamento_followup_1", templateVariables: mapa }
    ] });
    const arg = m(SalvarFunilService).mock.calls[0][0];
    expect(arg.passos[0].templateVariables).toBeNull();
    expect(arg.passos[1].templateVariables).toEqual(mapa);
  });

  it("lista os funis da empresa da conexão com os passos e as variáveis lidas", async () => {
    m(ListarFunisService).mockResolvedValue([{ id: 11, name: "Reagendar", description: null, active: true, stopOnReply: true, steps: [
      { position: 0, channel: "whatsapp", delayMinutes: 0, active: true, templateName: "t1", templateLanguage: "pt_BR", templateVariables: '{"1":{"origem":"contato","campo":"primeiroNome","padrao":"tudo bem"}}', body: null, media: null }
    ] }]);
    const r = await ListarFunisMensagensViaApi(3);
    expect(ListarFunisService).toHaveBeenCalledWith({ companyId: 21, all: true });
    expect(r[0]).toMatchObject({ id: 11, name: "Reagendar", stopOnReply: true });
    expect(r[0].steps[0]).toMatchObject({ templateName: "t1", delayMinutes: 0, templateVariables: { "1": { campo: "primeiroNome" } } });
  });

  it("a automação resolve a ação funnel por nome dentro da empresa", async () => {
    m(Tag.findOne).mockResolvedValue({ id: 5, name: "Orçamento enviado" });
    m(MessageFunnel.findOne).mockResolvedValue({ id: 11 });
    m(KanbanAutomation.create).mockResolvedValue({ id: 1, name: "x", active: true });
    const r = await CriarAutomacaoViaApi({ whatsappId: 3, name: "orcamento_enviado", column: "Orçamento enviado", triggers: [{ type: "on_enter" }], actions: [{ type: "agent_resume" }, { type: "funnel", funnelName: "Follow-up de orçamento" }] });
    expect(r.actions[1]).toEqual({ type: "funnel", funnelId: 11 });
  });
});

describe("modelo de pipeline pela API (26/10)", () => {
  it("aplica no funil da CONEXÃO, com a empresa do token; modelo ausente = assistência técnica", async () => {
    const r = await AplicarModeloViaApi({ whatsappId: 3, loja: { loja: "Mobicell", endereco: "Rua A, 1" } });
    expect(m(ApplyKanbanTemplateService)).toHaveBeenCalledWith({ templateId: "assistencia-tecnica", companyId: 21, pipelineId: 7, loja: { loja: "Mobicell", endereco: "Rua A, 1" } });
    expect(r.companyId).toBe(21);
    expect(r.criadas.map(t => t.name)).toEqual(["Agendado"]);
  });

  it("funil explícito é conferido contra a empresa; conexão desconhecida é recusada", async () => {
    // mockReset: um "Once" que sobrou de teste anterior na fila faria este cair no funil 7.
    m(Pipeline.findOne).mockReset().mockResolvedValue(null);
    // AppError não passa no instanceof Error do ts-jest: .rejects.toThrow diz "did not throw" mesmo lançando.
    await expect(AplicarModeloViaApi({ whatsappId: 3, templateId: "funil-de-vendas", pipelineId: 99 })).rejects.toMatchObject({ message: "Funil não encontrado" });
    m(Whatsapp.findByPk).mockResolvedValueOnce(null);
    await expect(AplicarModeloViaApi({ whatsappId: 404 })).rejects.toMatchObject({ statusCode: 404 });
  });

  // 20/11: Norte Cell (empresa 97) — cliente novo sem funil nenhum; o Rafael recebia 404 e o funil voltava a ser manual.
  describe("empresa nova, sem funil nenhum", () => {
    beforeEach(() => {
      m(pipelineDaConexao).mockResolvedValueOnce(null);
      m(Pipeline.findOne).mockReset().mockResolvedValue(null);
      m(garantirPipelinePadrao).mockClear();
      m(ApplyKanbanTemplateService).mockClear();
    });

    it("aplicar o modelo cria o funil padrão e aplica nele", async () => {
      await AplicarModeloViaApi({ whatsappId: 3 });
      expect(garantirPipelinePadrao).toHaveBeenCalledWith(21);
      expect(m(ApplyKanbanTemplateService)).toHaveBeenCalledWith(expect.objectContaining({ companyId: 21, pipelineId: 88 }));
    });

    it("criar coluna também cria o funil padrão", async () => {
      m(Tag.findOne).mockReset().mockResolvedValue(null);
      m(CreateService).mockResolvedValue({ id: 70, name: "Fechado", update: jest.fn() });
      m(Tag.findAll).mockResolvedValue([{ id: 70, position: 0 }]);
      await CriarColunaViaApi({ whatsappId: 3, name: "Fechado" });
      expect(m(CreateService)).toHaveBeenLastCalledWith(expect.objectContaining({ companyId: 21, pipelineId: 88 }));
    });

    it("automação NÃO inventa funil: continua 404", async () => {
      await expect(CriarAutomacaoViaApi({ whatsappId: 3, name: "aviso", triggers: [{ type: "on_enter" }], actions: [{ type: "agent_resume" }] })).rejects.toMatchObject({ message: "Funil não encontrado" });
      expect(garantirPipelinePadrao).not.toHaveBeenCalled();
    });
  });
});
