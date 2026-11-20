// Model mockado por factory (não carrega o Sequelize real / sem banco).
// O serviço passou a importar o EnviarParaSuporteService (2026-10-17), que puxa
// UpdateTicketService → config/auth (lança sem JWT_SECRET). Mock só do módulo;
// a função usada aqui é a `etiquetaDeSuporteDaEmpresa`.
jest.mock("../../MessageFunnelServices/InstalarFunilDeReagendamentoService", () => ({
  instalarReagendamentoSemEsperar: jest.fn()
}));
jest.mock("../../TicketServices/EnviarParaSuporteService", () => ({
  __esModule: true,
  default: jest.fn(),
  etiquetaDeSuporteDaEmpresa: jest.fn(async () => ({ id: 7, name: "Suporte", kanban: 0 }))
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), create: jest.fn() }
}));

// As automações do modelo são gravadas pelo model real em produção; aqui só
// se mede o que o serviço manda gravar.
jest.mock("../../../models/KanbanAutomation", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []), create: jest.fn(async (d: any) => d) }
}));

// Funil escolhido explicitamente é conferido contra a empresa antes de valer.
// O mock devolve o próprio id pedido: o que os testes daqui medem é o
// isolamento entre funis, não a conferência de dono — essa tem teste próprio.
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(async ({ where }: any) => ({ id: where.id })),
    findOrCreate: jest.fn()
  }
}));

// O modelo é aplicado a UM funil, e sem escolha explícita o serviço pergunta
// qual é o padrão da empresa. Sem este mock os testes morreriam no Sequelize
// real, num ponto que não tem nada a ver com o que eles medem.
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn(async () => ({ id: 77 })),
  garantirPipelinePadrao: jest.fn(async () => ({ id: 77 }))
}));

// Templates da Meta do modelo: conexão, listagem da WABA e criação são mockados;
// o que se mede é o que o serviço decide enviar.
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []) }
}));
jest.mock("../../TicketServices/ConfigurarFunilViaApiService", () => ({
  __esModule: true,
  CriarTemplateViaApi: jest.fn(async (r: any) => ({ name: r.name }))
}));
// Reposicionar a coluna nova ao lado da vizinha do modelo tem teste próprio
// (posicionarColuna.spec.ts); aqui só se mede QUANDO o serviço pede.
jest.mock("../posicionarColuna", () => ({
  __esModule: true,
  posicionarColunaDepois: jest.fn(async () => 0)
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  __esModule: true,
  listOfficialTemplates: jest.fn(async () => [])
}));

import ApplyKanbanTemplateService, { juntarEnvios } from "../ApplyKanbanTemplateService";
import Whatsapp from "../../../models/Whatsapp";
import { CriarTemplateViaApi } from "../../TicketServices/ConfigurarFunilViaApiService";
import { listOfficialTemplates } from "../../WABAServices/whatsappOfficialApi";
import { listarModelos, acharModelo } from "../kanbanTemplates";
import Tag from "../../../models/Tag";
import AppError from "../../../errors/AppError";
import Pipeline from "../../../models/Pipeline";
import KanbanAutomation from "../../../models/KanbanAutomation";
import { garantirPipelinePadrao } from "../../PipelineServices/ResolverPipelineService";
import { posicionarColunaDepois } from "../posicionarColuna";

const mock = (fn: any) => fn as jest.Mock;

const COMPANY = 10;
const MODELO = "assistencia-tecnica";

const colunaExistente = (name: string, position = 0) => ({
  id: Math.floor(Math.random() * 1000) + 1,
  name,
  position,
  companyId: COMPANY,
  kanban: 1
});

beforeEach(() => {
  jest.clearAllMocks();
  // `create` devolve o que recebeu, como o Sequelize faz.
  mock(Tag.create).mockImplementation(async (dados: any) => ({ ...dados }));
});

describe("catálogo de modelos", () => {
  it("todo modelo tem id, nome, descrição e ao menos duas colunas", () => {
    const modelos = listarModelos();
    expect(modelos.length).toBeGreaterThan(0);

    modelos.forEach(modelo => {
      expect(modelo.id).toMatch(/^[a-z0-9-]+$/);
      expect(modelo.name.length).toBeGreaterThan(0);
      expect(modelo.description.length).toBeGreaterThan(0);
      expect(modelo.columns.length).toBeGreaterThanOrEqual(2);
    });
  });

  it("os ids não se repetem", () => {
    const ids = listarModelos().map(m => m.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("nenhum modelo repete o nome de uma coluna", () => {
    listarModelos().forEach(modelo => {
      const nomes = modelo.columns.map(c => c.name.toLowerCase());
      expect(new Set(nomes).size).toBe(nomes.length);
    });
  });

  it("toda cor é um hex de 6 dígitos", () => {
    // O seletor de cor da tela e o `tagTones` esperam #RRGGBB; um valor curto
    // ou nomeado passaria batido aqui e quebraria só na renderização.
    listarModelos().forEach(modelo => {
      modelo.columns.forEach(coluna => {
        expect(coluna.color).toMatch(/^#[0-9A-Fa-f]{6}$/);
      });
    });
  });

  it("o modelo de assistência técnica é o pipeline real da operação", () => {
    // Medido na produção em 2026-08-13: 10 das 11 empresas tinham exatamente
    // esta sequência. Se alguém mudar, que seja de propósito.
    const modelo = acharModelo(MODELO);
    expect(modelo?.columns.map(c => c.name)).toEqual([
      "Suporte",
      "Agendado",
      "Vai sem agendar",
      "Orçamento enviado",
      "Recuperar orçamento",
      "Não compareceu",
      "Compareceu/Não fechou",
      "OS Aberta",
      "Perdido",
      "Serviço finalizado",
      "Fechado"
    ]);
  });
});

describe("aplicar em quadro vazio", () => {
  it("cria todas as colunas, na ordem do modelo", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    const resultado = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    // 10, não 11: "Suporte" é etiqueta desde 2026-10-17 — vira a etiqueta da
    // aba Suporte (etiquetaDeSuporteDaEmpresa), não coluna.
    expect(resultado.criadas).toHaveLength(10);
    expect(resultado.puladas).toEqual([]);
    expect(mock(Tag.create).mock.calls.map(c => c[0].name)).toEqual([
      "Agendado",
      "Vai sem agendar",
      "Orçamento enviado",
      "Recuperar orçamento",
      "Não compareceu",
      "Compareceu/Não fechou",
      "OS Aberta",
      "Perdido",
      "Serviço finalizado",
      "Fechado"
    ]);
  });

  it("grava position crescente — sem isso as colunas se embaralham", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

    const posicoes = mock(Tag.create).mock.calls.map(c => c[0].position);
    expect(posicoes).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("marca as colunas como kanban e da empresa certa", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

    mock(Tag.create).mock.calls.forEach(([dados]) => {
      expect(dados.kanban).toBe(1);
      expect(dados.companyId).toBe(COMPANY);
    });
  });
});

describe("aplicar em quadro que já tem colunas", () => {
  it("pula o que já existe e cria só o que falta", async () => {
    mock(Tag.findAll).mockResolvedValue([
      colunaExistente("Suporte", 0),
      colunaExistente("Fechado", 1)
    ]);

    const resultado = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(resultado.puladas).toEqual(["Suporte", "Fechado"]);
    expect(resultado.criadas.map((t: any) => t.name)).toEqual([
      "Agendado",
      "Vai sem agendar",
      "Orçamento enviado",
      "Recuperar orçamento",
      "Não compareceu",
      "Compareceu/Não fechou",
      "OS Aberta",
      "Perdido",
      "Serviço finalizado"
    ]);
  });

  it("nunca apaga nem altera coluna existente", async () => {
    mock(Tag.findAll).mockResolvedValue([colunaExistente("Suporte")]);

    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

    // O serviço só sabe criar. Se um dia alguém acrescentar destroy/update
    // aqui, este teste é o aviso.
    expect((Tag as any).destroy).toBeUndefined();
    expect((Tag as any).update).toBeUndefined();
  });

  it("as colunas novas entram DEPOIS das que já estavam lá", async () => {
    mock(Tag.findAll).mockResolvedValue([
      colunaExistente("Triagem", 0),
      colunaExistente("Orçamento", 7)
    ]);

    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

    const posicoes = mock(Tag.create).mock.calls.map(c => c[0].position);
    // maior posição existente é 7 → as novas começam em 8 ("Suporte" não é
    // coluna, então são 10)
    expect(posicoes[0]).toBe(8);
    expect(posicoes).toEqual([8, 9, 10, 11, 12, 13, 14, 15, 16, 17]);
  });

  it("ignora maiúscula e espaço ao comparar o nome", async () => {
    mock(Tag.findAll).mockResolvedValue([
      colunaExistente("  suporte "),
      colunaExistente("FECHADO")
    ]);

    const resultado = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(resultado.puladas).toEqual(["Suporte", "Fechado"]);
    expect(resultado.criadas).toHaveLength(9);
  });

  it("acento CONTA: 'Nao compareceu' não é 'Não compareceu'", async () => {
    // São dois nomes diferentes na tela. Tratar como iguais deixaria o quadro
    // sem a coluna, sem dizer por quê.
    mock(Tag.findAll).mockResolvedValue([colunaExistente("Nao compareceu")]);

    const resultado = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(resultado.puladas).toEqual([]);
    expect(resultado.criadas.map((t: any) => t.name)).toContain("Não compareceu");
  });

  it("aplicar duas vezes não duplica nada", async () => {
    mock(Tag.findAll).mockResolvedValue([]);
    const primeira = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    // Segunda passada: o quadro agora tem o que a primeira criou.
    mock(Tag.findAll).mockResolvedValue(primeira.criadas);
    mock(Tag.create).mockClear();

    const segunda = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(segunda.criadas).toEqual([]);
    expect(segunda.puladas).toHaveLength(10); // "Suporte" é etiqueta, não conta
    expect(Tag.create).not.toHaveBeenCalled();
  });

  it("quadro completo devolve criadas vazio — a tela precisa poder dizer isso", async () => {
    const modelo = acharModelo(MODELO)!;
    mock(Tag.findAll).mockResolvedValue(
      modelo.columns.map((c, i) => colunaExistente(c.name, i))
    );

    const resultado = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(resultado.criadas).toEqual([]);
    expect(resultado.puladas).toHaveLength(modelo.columns.length);
  });
});

describe("modelo inexistente", () => {
  it("dá 404 e não cria coluna nenhuma", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    /*
     * `toThrow(AppError)` NÃO serve aqui: o `AppError` do projeto não estende
     * `Error`, e o jest não consegue casar a classe de um lançado que não é
     * Error — ele relata "did not throw" mesmo com a promessa rejeitada, que
     * é o oposto do que aconteceu. Daí `toBeInstanceOf` e a checagem do
     * statusCode, que é o que a tela realmente vê.
     */
    const erro = await ApplyKanbanTemplateService({
      templateId: "nao-existe",
      companyId: COMPANY
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(404);
    expect(Tag.create).not.toHaveBeenCalled();
  });
});

describe("isolamento entre empresas", () => {
  it("só olha as colunas da própria empresa", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

    expect(mock(Tag.findAll).mock.calls[0][0].where).toEqual({
      companyId: COMPANY,
      kanban: 1,
      // Sem funil escolhido, o padrão da empresa (mockado como 77).
      pipelineId: 77
    });
  });
});

describe("isolamento entre funis", () => {
  it("compara com as colunas DAQUELE funil, não com as da empresa", async () => {
    // Com dois funis, conferir contra a empresa inteira faria o modelo pular
    // "Fechado" no funil novo porque o funil de vendas já tem uma — e o quadro
    // nasceria incompleto sem dizer por quê.
    mock(Tag.findAll).mockResolvedValue([]);

    await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY,
      pipelineId: 42
    });

    expect(mock(Tag.findAll).mock.calls[0][0].where).toEqual({
      companyId: COMPANY,
      kanban: 1,
      pipelineId: 42
    });
  });

  it("a coluna criada nasce NO funil pedido", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY,
      pipelineId: 42
    });

    const criadas = mock(Tag.create).mock.calls.map(c => c[0]);
    expect(criadas.length).toBeGreaterThan(0);
    criadas.forEach(coluna => expect(coluna.pipelineId).toBe(42));
  });
});

/*
 * O botão "Usar um modelo" existe para o quadro VAZIO — e era exatamente aí
 * que ele falhava: a migração de 2026-08-26 semeou o funil "Principal" só nas
 * empresas que já tinham coluna de Kanban, então as 7 de quadro vazio (medido
 * em 2026-08-27: 11, 14, 22, 26, 27, 28 e 29) recebiam ERR_PIPELINE_NOT_FOUND.
 * O recurso não funcionava para 100% do público dele.
 */
describe("empresa que ainda não tem funil", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("cria o funil padrão em vez de recusar com 404", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    const resultado = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(garantirPipelinePadrao).toHaveBeenCalledWith(COMPANY);
    expect(resultado.criadas.length).toBeGreaterThan(0);
    // Sem `pipelineId` escolhido, nada é conferido contra a empresa: não há id
    // vindo de fora para desconfiar.
    expect(mock(Pipeline.findOne)).not.toHaveBeenCalled();
  });

  it("recusa funil que não é da empresa", async () => {
    mock(Tag.findAll).mockResolvedValue([]);
    mock(Pipeline.findOne).mockResolvedValueOnce(null);

    const erro = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY,
      pipelineId: 999
    }).catch(e => e);

    // `toThrow(AppError)` não funciona neste projeto: o AppError não estende
    // Error e o jest relata "did not throw". Ver o CLAUDE.md.
    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_PIPELINE_NOT_FOUND");
    // E nada é criado no funil de outra empresa.
    expect(mock(Tag.create)).not.toHaveBeenCalled();
  });
});

describe("automações do modelo", () => {
  beforeEach(() => {
    let proximoId = 100;
    mock(Tag.create).mockImplementation(async (dados: any) => ({
      ...dados,
      id: proximoId++
    }));
    mock(KanbanAutomation.findAll).mockResolvedValue([]);
    // Conexão oficial com os dois templates do modelo já aprovados: é o caso em que a automação nasce ligada.
    mock(Whatsapp.findAll).mockResolvedValue([{ id: 5, channel: "official", officialWabaId: "waba1" }]);
    mock(listOfficialTemplates).mockResolvedValue([
      { name: "pronto_retirada", status: "APPROVED" },
      { name: "avaliacao_google", status: "APPROVED" }
    ]);
  });

  const gravadas = () =>
    mock(KanbanAutomation.create).mock.calls.map(c => c[0] as any);

  /*
   * 20/11/2026 (Norte Cell): a automação nascia ligada com o template ainda em análise — ou nem enviado, por falta
   * do link do Google — e falhava em silêncio a cada card que entrava na coluna.
   */
  describe("template ainda não aprovado", () => {
    it("nasce DESLIGADA e marcada; a aprovada nasce ligada", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(listOfficialTemplates).mockResolvedValue([
        { name: "pronto_retirada", status: "APPROVED" },
        { name: "avaliacao_google", status: "PENDING" }
      ]);

      const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

      expect(r.automacoesCriadas).toEqual(["pronto_retirada", "avaliacao_google"]);
      expect(r.automacoesAguardandoTemplate).toEqual(["avaliacao_google"]);
      const por = (t: string) => gravadas().find(g => g.name === t);
      expect(por("pronto_retirada").active).toBe(true);
      expect(JSON.parse(por("pronto_retirada").settings).aguardandoTemplate).toBeUndefined();
      expect(por("avaliacao_google").active).toBe(false);
      expect(JSON.parse(por("avaliacao_google").settings)).toMatchObject({ aguardandoTemplate: true, respectBusinessHours: true });
    });

    it("empresa sem conexão oficial: nenhuma nasce ligada (não há por onde o template sair)", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(Whatsapp.findAll).mockResolvedValue([]);

      const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

      expect(r.automacoesAguardandoTemplate).toEqual(["pronto_retirada", "avaliacao_google"]);
      gravadas().forEach(g => expect(g.active).toBe(false));
    });

    it("a Meta não respondeu a listagem: não dá para saber, nasce ligada como antes", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(listOfficialTemplates).mockRejectedValue(new Error("timeout"));

      const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

      expect(r.automacoesAguardandoTemplate).toEqual([]);
      gravadas().forEach(g => expect(g.active).toBe(true));
    });

    it("a WABA é lida uma vez só para automações e templates", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(listOfficialTemplates).mockClear();
      await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
      expect(listOfficialTemplates).toHaveBeenCalledTimes(1);
    });
  });

  /*
   * 20/11/2026 (Top Phone): empresa com 2 números em contas diferentes da Meta. Só a primeira conexão recebia os
   * templates; a outra ficava sem, e a automação (que é da empresa) não tinha o que enviar nos cards dela.
   */
  describe("empresa com duas contas da Meta (dois números)", () => {
    const DUAS = [
      { id: 154, name: "Vendas", channel: "official", officialWabaId: "wabaA" },
      { id: 155, name: "Assistência", channel: "official", officialWabaId: "wabaB" }
    ];
    const enviados = () => mock(CriarTemplateViaApi).mock.calls.map(c => `${(c[0] as any).whatsappId}:${(c[0] as any).name}`);
    const LOJA = { loja: "Top Phone", endereco: "Av. São Paulo, 1", linkGoogle: "https://g.page/r/x/review" };

    it("cada conta recebe os templates que ainda não tem", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(Whatsapp.findAll).mockResolvedValue(DUAS);
      mock(CriarTemplateViaApi).mockClear();
      mock(listOfficialTemplates).mockImplementation(async (c: any) =>
        c.id === 155 ? [{ name: "pronto_retirada", status: "PENDING" }] : []
      );

      const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY, loja: LOJA });

      expect(enviados()).toContain("154:pronto_retirada");
      expect(enviados()).toContain("154:avaliacao_google");
      expect(enviados()).toContain("155:avaliacao_google");
      expect(enviados()).not.toContain("155:pronto_retirada"); // a 155 já tinha
      expect(r.templatesCriados).toContain("pronto_retirada");
      expect(r.templatesPulados).not.toContain("pronto_retirada"); // foi criado numa das contas: não é "já existia"
    });

    it("dois números na MESMA conta: envia uma vez só", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(Whatsapp.findAll).mockResolvedValue([DUAS[0], { ...DUAS[1], officialWabaId: "wabaA" }]);
      mock(CriarTemplateViaApi).mockClear();
      mock(listOfficialTemplates).mockResolvedValue([]);

      await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY, loja: LOJA });

      expect(enviados().filter(x => x.endsWith(":pronto_retirada"))).toEqual(["154:pronto_retirada"]);
    });

    it("automação só nasce ligada se o template está aprovado nas DUAS contas", async () => {
      mock(Tag.findAll).mockResolvedValue([]);
      mock(Whatsapp.findAll).mockResolvedValue(DUAS);
      mock(listOfficialTemplates).mockImplementation(async (c: any) =>
        c.id === 154
          ? [{ name: "pronto_retirada", status: "APPROVED" }, { name: "avaliacao_google", status: "APPROVED" }]
          : [{ name: "pronto_retirada", status: "APPROVED" }, { name: "avaliacao_google", status: "PENDING" }]
      );

      const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY, loja: LOJA });

      expect(r.automacoesAguardandoTemplate).toEqual(["avaliacao_google"]);
      expect(gravadas().find(g => g.name === "pronto_retirada").active).toBe(true);
      expect(gravadas().find(g => g.name === "avaliacao_google").active).toBe(false);
    });

    it("pendência igual nas duas aparece uma vez; a de uma conta só diz qual", () => {
      const r = juntarEnvios(
        [{ rotulo: "Vendas" }, { rotulo: "Assistência" }],
        [
          { templatesCriados: ["a"], templatesPulados: ["b"], templatesPendentes: [{ name: "c", motivo: "falta link" }, { name: "d", motivo: "Meta recusou" }] },
          { templatesCriados: [], templatesPulados: ["a", "b"], templatesPendentes: [{ name: "c", motivo: "falta link" }] }
        ]
      );
      expect(r.templatesCriados).toEqual(["a"]);
      expect(r.templatesPulados).toEqual(["b"]);
      expect(r.templatesPendentes).toEqual([
        { name: "c", motivo: "falta link" },
        { name: "d", motivo: "Meta recusou (conexão Vendas)" }
      ]);
    });
  });

  it("cria as duas automações de template do pipeline real, cada uma na coluna certa", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    const r = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(r.automacoesCriadas).toEqual([
      "pronto_retirada",
      "avaliacao_google"
    ]);

    const idDa = (nome: string) =>
      mock(Tag.create).mock.results.find((x: any, i: number) =>
        mock(Tag.create).mock.calls[i][0].name === nome
      )?.value;

    const porTemplate = (t: string) =>
      gravadas().find(g => JSON.parse(g.actions)[0].templateName === t);

    expect(porTemplate("avaliacao_google").tagId).toBe(109); // Fechado ("Suporte" não é coluna: ids deslocam 1)
    expect(porTemplate("pronto_retirada").tagId).toBe(108); // Serviço finalizado
    expect(idDa("Fechado")).toBeDefined();
  });

  it("nasce ativa, ao entrar na coluna, da empresa e com 30 s entre envios", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });

    gravadas().forEach(g => {
      expect(g.companyId).toBe(COMPANY);
      expect(g.active).toBe(true);
      expect(JSON.parse(g.triggers)).toEqual([{ type: "on_enter" }]);
      expect(JSON.parse(g.actions)[0].type).toBe("template");
      expect(JSON.parse(g.settings).intervalValue).toBe(30);
    });
  });

  it("só manda template SEM variável — a ação do Kanban não preenche {{n}}", () => {
    const nomesComVariavel = ["pronto_para_retirada", "nao_compareceu"];
    (acharModelo(MODELO)?.automations || []).forEach(a => {
      expect(nomesComVariavel).not.toContain(a.templateName);
    });
  });

  it("coluna que já tem a automação do template é pulada — aplicar de novo não duplica", async () => {
    mock(Tag.findAll).mockResolvedValue([]);
    mock(KanbanAutomation.findAll).mockImplementation(async ({ where }: any) =>
      where.tagId === 109 // Fechado
        ? [{ id: 1, actions: JSON.stringify([{ type: "template", templateName: "avaliacao_google" }]) }]
        : []
    );

    const r = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(r.automacoesPuladas).toEqual(["avaliacao_google"]);
    expect(r.automacoesCriadas).toHaveLength(1);
  });

  it("automação diferente na mesma coluna é respeitada, e a do modelo entra", async () => {
    mock(Tag.findAll).mockResolvedValue([]);
    mock(KanbanAutomation.findAll).mockResolvedValue([
      { id: 9, actions: JSON.stringify([{ type: "notify" }]) }
    ] as any);

    const r = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY
    });

    expect(r.automacoesCriadas).toHaveLength(2);
  });

  it("modelo sem automações não grava nenhuma", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    const r = await ApplyKanbanTemplateService({
      templateId: "funil-de-vendas",
      companyId: COMPANY
    });

    expect(r.automacoesCriadas).toEqual([]);
    expect(KanbanAutomation.create).not.toHaveBeenCalled();
  });
});

describe("templates da Meta do modelo", () => {
  const OFICIAL = { id: 5, channel: "official", officialWabaId: "waba1" };

  beforeEach(() => {
    mock(Tag.findAll).mockResolvedValue([]);
    mock(Whatsapp.findAll).mockResolvedValue([OFICIAL]);
    mock(listOfficialTemplates).mockResolvedValue([]);
  });

  it("o modelo leva os 4 templates do doc (o de não compareceu é do funil)", () => {
    expect(acharModelo(MODELO)?.metaTemplates?.map(t => t.name)).toEqual([
      "pronto_retirada",
      "avaliacao_google",
      "confirmacao_agendamento",
      "follow1dia"
    ]);
  });

  it("Perdido nasce com o papel 'lost'", async () => {
    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    const perdido = mock(Tag.create).mock.calls
      .map(c => c[0])
      .find((d: any) => d.name === "Perdido");
    expect(perdido.papel).toBe("lost");
  });

  it("sem dados da loja envia os 2 genéricos e deixa 2 pendentes com o motivo", async () => {
    const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    expect(r.templatesCriados).toEqual([
      "confirmacao_agendamento",
      "follow1dia"
    ]);
    expect(r.templatesPendentes.map(p => p.name)).toEqual(["pronto_retirada", "avaliacao_google"]);
    expect(r.templatesPendentes[0].motivo).toMatch(/nome da loja e endereço/);
  });

  it("com os dados da loja envia os 4, sem placeholder no texto", async () => {
    const r = await ApplyKanbanTemplateService({
      templateId: MODELO,
      companyId: COMPANY,
      loja: { loja: "Loja X", endereco: "Rua A, 10", linkGoogle: "https://g.page/r/abc" }
    });
    expect(r.templatesCriados).toHaveLength(4);
    expect(r.templatesPendentes).toEqual([]);
    const corpos = mock(CriarTemplateViaApi).mock.calls.map(c => c[0].body).join(" | ");
    expect(corpos).toContain("Loja X - Rua A, 10");
    expect(corpos).not.toMatch(/\{\{(loja|endereco|linkGoogle)\}\}/);
  });

  it("template que a WABA já tem é pulado, não enviado de novo", async () => {
    mock(listOfficialTemplates).mockResolvedValue([{ name: "follow1dia", status: "APPROVED" }]);
    const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    expect(r.templatesPulados).toEqual(["follow1dia"]);
    expect(mock(CriarTemplateViaApi).mock.calls.map(c => c[0].name)).not.toContain("follow1dia");
  });

  it("sem conexão oficial: colunas e automações saem, templates ficam pendentes", async () => {
    mock(Whatsapp.findAll).mockResolvedValue([]);
    const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    expect(r.criadas.length).toBeGreaterThan(0);
    expect(r.templatesCriados).toEqual([]);
    expect(r.templatesPendentes).toHaveLength(4);
    expect(r.templatesPendentes[0].motivo).toMatch(/conexão oficial/);
  });

  it("a Meta recusar um template não derruba a aplicação", async () => {
    mock(CriarTemplateViaApi).mockRejectedValueOnce(new Error("Meta recusou o template: cartão ausente"));
    const r = await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    expect(r.templatesPendentes.some(p => /cartão ausente/.test(p.motivo))).toBe(true);
    expect(r.criadas.length).toBeGreaterThan(0);
  });
});

describe("orçamento logo depois do agendamento (16/10/2026)", () => {
  it("'Recuperar orçamento' nasce segurando o agente pausado; as outras não", async () => {
    mock(Tag.findAll).mockResolvedValue([]);
    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    const seguram = mock(Tag.create).mock.calls.filter(c => c[0].manterAgentePausado).map(c => c[0].name);
    expect(seguram).toEqual(["Recuperar orçamento"]);
  });

  it("quadro vazio já nasce na ordem do modelo — não reposiciona nada", async () => {
    mock(Tag.findAll).mockResolvedValue([]);
    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    expect(posicionarColunaDepois).not.toHaveBeenCalled();
  });

  it("quadro existente: coluna nova vai logo depois da vizinha do modelo que o quadro tem", async () => {
    const vai = { ...colunaExistente("Vai sem agendar", 3), id: 501 };
    mock(Tag.findAll).mockResolvedValue([
      { ...colunaExistente("Suporte", 1), id: 500 },
      vai,
      { ...colunaExistente("Fechado", 6), id: 502 }
    ]);
    let id = 900;
    mock(Tag.create).mockImplementation(async (d: any) => ({ ...d, id: ++id }));
    await ApplyKanbanTemplateService({ templateId: MODELO, companyId: COMPANY });
    const nomePorId = new Map(mock(Tag.create).mock.calls.map((c, i) => [901 + i, c[0].name]));
    nomePorId.set(501, "Vai sem agendar");
    const pares = mock(posicionarColunaDepois).mock.calls.map(c => [nomePorId.get(c[2]), nomePorId.get(c[3])]);
    expect(pares).toContainEqual(["Orçamento enviado", "Vai sem agendar"]);
    expect(pares).toContainEqual(["Recuperar orçamento", "Orçamento enviado"]);
    // "Agendado" não tem vizinha anterior no quadro ("Suporte" existe → vai depois dela)
    expect(pares).toContainEqual(["Agendado", undefined]);
  });
});
