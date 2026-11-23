jest.mock("../../../models/Whatsapp", () => ({ findAll: jest.fn() }));
jest.mock("../../../models/Tag", () => ({ findAll: jest.fn() }));
jest.mock("../../../models/KanbanAutomation", () => ({
  findAll: jest.fn(),
  create: jest.fn()
}));
jest.mock("../../../models/MessageFunnel", () => ({ findAll: jest.fn() }));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  createOfficialTemplate: jest.fn(),
  listOfficialTemplates: jest.fn()
}));
jest.mock("../SalvarFunilService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import Whatsapp from "../../../models/Whatsapp";
import Tag from "../../../models/Tag";
import KanbanAutomation from "../../../models/KanbanAutomation";
import MessageFunnel from "../../../models/MessageFunnel";
import {
  createOfficialTemplate,
  listOfficialTemplates
} from "../../WABAServices/whatsappOfficialApi";
import SalvarFunilService from "../SalvarFunilService";
import Instalar from "../InstalarFunilDeReagendamentoService";
import {
  PASSOS_DO_REAGENDAMENTO,
  TEMPLATES_DO_REAGENDAMENTO,
  ehAutomacaoAntigaDeNaoCompareceu,
  ehColunaGatilho
} from "../modeloReagendamento";

const mock = (f: any) => f as jest.Mock;

const conexao = (id: number, waba: string) => ({
  id,
  channel: "official",
  officialWabaId: waba,
  officialAccessToken: "tok"
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findAll).mockResolvedValue([conexao(19, "w1")]);
  mock(listOfficialTemplates).mockResolvedValue([]);
  mock(MessageFunnel.findAll).mockResolvedValue([]);
  mock(SalvarFunilService).mockResolvedValue({ id: 77 });
  mock(Tag.findAll).mockResolvedValue([
    { id: 30, name: "Não compareceu", pipelineId: 8 },
    { id: 31, name: "Agendado", pipelineId: 8 }
  ]);
  mock(KanbanAutomation.findAll).mockResolvedValue([]);
  mock(KanbanAutomation.create).mockResolvedValue({ id: 500 });
});

describe("modelo", () => {
  it("reconhece a coluna sem acento e sem maiúscula, e não a variante", () => {
    expect(ehColunaGatilho("NÃO COMPARECEU")).toBe(true);
    expect(ehColunaGatilho(" não  compareceu ")).toBe(true);
    expect(ehColunaGatilho("Não compareceu/ agendou")).toBe(false);
  });

  it("só a automação que manda follow_nao_compareceu* é a antiga", () => {
    expect(
      ehAutomacaoAntigaDeNaoCompareceu(
        JSON.stringify([{ type: "template", templateName: "follow_nao_compareceu_1" }])
      )
    ).toBe(true);
    expect(
      ehAutomacaoAntigaDeNaoCompareceu([{ type: "agent_resume" }])
    ).toBe(false);
  });

  it("o último passo preenche {{1}} com o primeiro nome e tem reserva", () => {
    expect(PASSOS_DO_REAGENDAMENTO.map(p => p.delayMinutes)).toEqual([0, 60, 240]);
    expect(PASSOS_DO_REAGENDAMENTO[2].templateVariables["1"]).toEqual({
      origem: "contato",
      campo: "primeiroNome",
      padrao: "tudo bem"
    });
    const corpo = TEMPLATES_DO_REAGENDAMENTO[2].components[0];
    expect(corpo.text).toContain("{{1}}");
    expect(corpo.example.body_text[0]).toHaveLength(1);
  });
});

describe("instalação", () => {
  it("cria os 3 templates, o funil e a automação na coluna", async () => {
    const r = await Instalar(5);

    expect(mock(createOfficialTemplate).mock.calls.map(c => c[0].name)).toEqual([
      "nao_compareceu",
      "follow_reagendamento_1",
      "follow_reagendamento_2"
    ]);
    expect(r.funilCriado).toBe(true);
    const auto = mock(KanbanAutomation.create).mock.calls[0][0];
    expect(auto.tagId).toBe(30);
    expect(auto.pipelineId).toBe(8);
    expect(JSON.parse(auto.actions)).toEqual([
      { type: "funnel", body: "", funnelId: 77 }
    ]);
    expect(r.erros).toEqual([]);
  });

  it("na conexão nova vai também o pronto_retirada; no backfill não", async () => {
    await Instalar(5, { comProntoRetirada: true });
    const nomes = mock(createOfficialTemplate).mock.calls.map(c => c[0].name);
    expect(nomes).toContain("pronto_retirada");
    const pr = mock(createOfficialTemplate).mock.calls.find(c => c[0].name === "pronto_retirada")[0];
    expect(pr.category).toBe("UTILITY");
    // sem variável: serve ao aviso da O.S. e à automação sem configurar nada
    expect(JSON.stringify(pr.components)).not.toContain("{{");

    mock(createOfficialTemplate).mockClear();
    await Instalar(5);
    expect(mock(createOfficialTemplate).mock.calls.map(c => c[0].name)).not.toContain("pronto_retirada");
  });

  it("conta que já tem pronto_retirada (com endereço) não ganha outro", async () => {
    mock(listOfficialTemplates).mockResolvedValue([{ name: "pronto_retirada", language: "pt_BR" }]);
    const r = await Instalar(5, { comProntoRetirada: true });
    expect(r.templates[0].jaExistiam).toContain("pronto_retirada");
  });

  it("template que a conta já tem não é criado de novo", async () => {
    mock(listOfficialTemplates).mockResolvedValue([
      { name: "nao_compareceu", language: "pt_BR" }
    ]);
    const r = await Instalar(5);
    expect(r.templates[0].jaExistiam).toEqual(["nao_compareceu"]);
    expect(createOfficialTemplate).toHaveBeenCalledTimes(2);
  });

  it("duas conexões da mesma WABA criam os templates uma vez só", async () => {
    mock(Whatsapp.findAll).mockResolvedValue([conexao(1, "w1"), conexao(2, "w1")]);
    await Instalar(5);
    expect(listOfficialTemplates).toHaveBeenCalledTimes(1);
  });

  it("desativa a automação antiga e mantém a que faz outra coisa", async () => {
    const antiga = {
      id: 14,
      active: true,
      actions: JSON.stringify([{ type: "template", templateName: "follow_nao_compareceu_1" }]),
      update: jest.fn()
    };
    const outra = {
      id: 15,
      active: true,
      actions: JSON.stringify([{ type: "agent_resume" }]),
      update: jest.fn()
    };
    mock(KanbanAutomation.findAll).mockResolvedValue([antiga, outra]);

    const r = await Instalar(5);

    expect(antiga.update).toHaveBeenCalledWith({ active: false });
    expect(outra.update).not.toHaveBeenCalled();
    expect(r.automacoesDesativadas).toEqual([14]);
  });

  it("funil e automação já existentes não são duplicados", async () => {
    mock(MessageFunnel.findAll).mockResolvedValue([{ id: 45, name: "reagendamento" }]);
    mock(KanbanAutomation.findAll).mockResolvedValue([
      { id: 338, active: true, actions: JSON.stringify([{ type: "funnel", funnelId: 45 }]) }
    ]);

    const r = await Instalar(9);

    expect(SalvarFunilService).not.toHaveBeenCalled();
    expect(KanbanAutomation.create).not.toHaveBeenCalled();
    expect(r.funilId).toBe(45);
  });

  it("simular não cria nada", async () => {
    const r = await Instalar(5, { simular: true });
    expect(createOfficialTemplate).not.toHaveBeenCalled();
    expect(SalvarFunilService).not.toHaveBeenCalled();
    expect(KanbanAutomation.create).not.toHaveBeenCalled();
    expect(r.templates[0].criados).toHaveLength(3);
  });

  it("recusa da Meta num template não impede os outros nem lança", async () => {
    mock(createOfficialTemplate)
      .mockRejectedValueOnce({ response: { data: { error: { message: "nome em uso" } } } })
      .mockResolvedValue({});
    const r = await Instalar(5);
    expect(r.templates[0].falhas[0]).toMatch(/nao_compareceu: nome em uso/);
    expect(r.templates[0].criados).toHaveLength(2);
    expect(KanbanAutomation.create).toHaveBeenCalled();
  });
});
