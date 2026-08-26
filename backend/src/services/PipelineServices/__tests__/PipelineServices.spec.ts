/*
 * Os funis do Kanban.
 *
 * O que estes testes protegem não é o CRUD — é a regra que atravessa o
 * sistema: **`Tickets.pipelineId` nulo quer dizer "o padrão da empresa", nunca
 * "nenhum"**. É ela que permitiu não carimbar os 39 mil atendimentos que já
 * existiam, e é ela que some sem deixar rastro se alguém "simplificar" a
 * resolução para um `findByPk`.
 */

jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    count: jest.fn()
  }
}));

jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn(), count: jest.fn() }
}));

jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));

jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import {
  pipelinePadrao,
  pipelineDoTicket,
  pipelineDaConexao
} from "../ResolverPipelineService";
import CreatePipelineService from "../CreatePipelineService";
import UpdatePipelineService from "../UpdatePipelineService";
import DeletePipelineService from "../DeletePipelineService";
import Pipeline from "../../../models/Pipeline";
import Tag from "../../../models/Tag";
import Ticket from "../../../models/Ticket";
import Whatsapp from "../../../models/Whatsapp";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;
const EMPRESA = 10;

beforeEach(() => jest.clearAllMocks());

describe("qual funil vale", () => {
  it("o padrão é o de menor POSIÇÃO, e a consulta pede nessa ordem", async () => {
    // Se a ordem virar por id, o padrão da empresa muda sozinho assim que
    // alguém criar um funil — e os cards sem carimbo migram de quadro sem
    // ninguém ter tocado neles.
    mock(Pipeline.findOne).mockResolvedValue({ id: 3 });

    await pipelinePadrao(EMPRESA);

    const args = mock(Pipeline.findOne).mock.calls[0][0];
    expect(args.where).toEqual({ companyId: EMPRESA });
    expect(args.order).toEqual([
      ["position", "ASC"],
      ["id", "ASC"]
    ]);
  });

  it("nulo no ticket cai no PADRÃO, e não em nenhum", async () => {
    mock(Pipeline.findOne).mockResolvedValue({ id: 3 });
    await expect(pipelineDoTicket(EMPRESA, null)).resolves.toBe(3);
  });

  it("ticket carimbado não pergunta o padrão", async () => {
    // A consulta a mais aconteceria a cada card do quadro.
    await expect(pipelineDoTicket(EMPRESA, 9)).resolves.toBe(9);
    expect(Pipeline.findOne).not.toHaveBeenCalled();
  });

  it("empresa sem funil nenhum devolve null, e não cria um sozinha", async () => {
    // Um "Principal" nascendo por efeito colateral de alguém abrir o Kanban
    // apareceria em empresas que não usam o recurso.
    mock(Pipeline.findOne).mockResolvedValue(null);
    await expect(pipelineDoTicket(EMPRESA, null)).resolves.toBeNull();
    expect(Pipeline.create).not.toHaveBeenCalled();
  });

  it("a conexão manda no funil do lead que chega por ela", async () => {
    // É o que resolve a Ritech: Varejo e Atacado no mesmo painel.
    mock(Whatsapp.findOne).mockResolvedValue({ id: 34, pipelineId: 8 });
    await expect(pipelineDaConexao(EMPRESA, 34)).resolves.toBe(8);
    expect(Pipeline.findOne).not.toHaveBeenCalled();
  });

  it("conexão sem escolha cai no padrão da empresa", async () => {
    mock(Whatsapp.findOne).mockResolvedValue({ id: 34, pipelineId: null });
    mock(Pipeline.findOne).mockResolvedValue({ id: 3 });
    await expect(pipelineDaConexao(EMPRESA, 34)).resolves.toBe(3);
  });

  it("a conexão é procurada DENTRO da empresa", async () => {
    // Sem o companyId, um id solto amarraria o lead ao funil de outro cliente
    // do CRM.
    mock(Whatsapp.findOne).mockResolvedValue(null);
    mock(Pipeline.findOne).mockResolvedValue({ id: 3 });

    await pipelineDaConexao(EMPRESA, 34);

    expect(mock(Whatsapp.findOne).mock.calls[0][0].where).toEqual({
      id: 34,
      companyId: EMPRESA
    });
  });
});

describe("criar funil", () => {
  it("nome vazio não vira funil", async () => {
    const erro = await CreatePipelineService({
      companyId: EMPRESA,
      name: "   "
    }).catch(e => e);
    expect(erro).toBeInstanceOf(AppError);
    expect(Pipeline.create).not.toHaveBeenCalled();
  });

  it("nome repetido é recusado, ignorando caixa e espaço", async () => {
    mock(Pipeline.findAll).mockResolvedValue([{ id: 1, name: "Vendas" }]);

    const erro = await CreatePipelineService({
      companyId: EMPRESA,
      name: "  vendas "
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(Pipeline.create).not.toHaveBeenCalled();
  });

  it("acento CONTA, como nos motivos de finalização", async () => {
    // Tratar "Pos-venda" e "Pós-venda" como iguais esconderia um funil que o
    // admin acha que criou.
    mock(Pipeline.findAll).mockResolvedValue([{ id: 1, name: "Pós-venda" }]);
    mock(Pipeline.create).mockResolvedValue({ id: 2 });

    await CreatePipelineService({ companyId: EMPRESA, name: "Pos-venda" });

    expect(Pipeline.create).toHaveBeenCalled();
  });

  it("o primeiro nasce na posição 0 — é ele o padrão da empresa", async () => {
    mock(Pipeline.findAll).mockResolvedValue([]);
    mock(Pipeline.create).mockImplementation(async (d: any) => d);

    await CreatePipelineService({ companyId: EMPRESA, name: "Vendas" });

    expect(mock(Pipeline.create).mock.calls[0][0].position).toBe(0);
  });

  it("o seguinte entra no FIM, para não roubar o padrão de quem já existia", async () => {
    mock(Pipeline.findAll).mockResolvedValue([
      { id: 1, name: "Vendas", position: 0 },
      { id: 2, name: "Assistência", position: 5 }
    ]);
    mock(Pipeline.create).mockImplementation(async (d: any) => d);

    await CreatePipelineService({ companyId: EMPRESA, name: "Novo" });

    expect(mock(Pipeline.create).mock.calls[0][0].position).toBe(6);
  });
});

describe("coluna de fechamento", () => {
  it("é conferida contra ESTE funil, não contra a empresa", async () => {
    // Apontar o "Fechado" do funil de vendas como fechamento da assistência
    // faria o card pular de quadro sozinho quando alguém lançasse um valor.
    mock(Pipeline.findOne).mockResolvedValue({ id: 7, update: jest.fn() });
    mock(Tag.findOne).mockResolvedValue(null);

    const erro = await UpdatePipelineService({
      id: 7,
      companyId: EMPRESA,
      closedTagId: 99
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(mock(Tag.findOne).mock.calls[0][0].where).toEqual({
      id: 99,
      companyId: EMPRESA,
      kanban: 1,
      pipelineId: 7
    });
  });

  it("null desliga o fechamento por valor", async () => {
    const update = jest.fn();
    mock(Pipeline.findOne).mockResolvedValue({ id: 7, update });

    await UpdatePipelineService({
      id: 7,
      companyId: EMPRESA,
      closedTagId: null
    });

    expect(update).toHaveBeenCalledWith({ closedTagId: null });
    expect(Tag.findOne).not.toHaveBeenCalled();
  });
});

describe("apagar funil", () => {
  it("recusa enquanto houver coluna, com o motivo na tela", async () => {
    // A FK é SET NULL: apagar não destruiria nada, mas deixaria colunas sem
    // quadro nenhum — elas sumiriam da tela continuando penduradas nos cards.
    mock(Pipeline.findOne).mockResolvedValue({ id: 7, destroy: jest.fn() });
    mock(Tag.count).mockResolvedValue(4);

    const erro = await DeletePipelineService(7, EMPRESA).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_PIPELINE_HAS_COLUMNS");
  });

  it("não apaga o ÚLTIMO enquanto houver card sem funil", async () => {
    // Sem padrão, todo card com pipelineId nulo — que são os 39 mil anteriores
    // aos funis — ficaria fora de qualquer quadro.
    const destroy = jest.fn();
    mock(Pipeline.findOne).mockResolvedValue({ id: 7, destroy });
    mock(Tag.count).mockResolvedValue(0);
    mock(Pipeline.count).mockResolvedValue(1);
    mock(Ticket.count).mockResolvedValue(1200);

    const erro = await DeletePipelineService(7, EMPRESA).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_PIPELINE_LAST_ONE");
    expect(destroy).not.toHaveBeenCalled();
  });

  it("apaga quando está vazio e não é o último", async () => {
    const destroy = jest.fn();
    mock(Pipeline.findOne).mockResolvedValue({ id: 7, destroy });
    mock(Tag.count).mockResolvedValue(0);
    mock(Pipeline.count).mockResolvedValue(3);

    await DeletePipelineService(7, EMPRESA);

    expect(destroy).toHaveBeenCalled();
  });
});
