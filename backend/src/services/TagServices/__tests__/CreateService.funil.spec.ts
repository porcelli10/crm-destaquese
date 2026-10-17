/*
 * Em qual FUNIL a coluna do Kanban nasce.
 *
 * Levantado a partir de "criei uma coluna no funil Roleta e ela apareceu no
 * Principal", em 2026-08-27. Eram DOIS defeitos com o mesmo sintoma:
 *
 *   1. a tela do Kanban não mandava o funil, e o servidor caía no padrão;
 *   2. o `findOrCreate` procurava por nome+cor em toda a empresa, sem o funil,
 *      e DEVOLVIA a coluna homônima do outro quadro — sem criar nada e sem
 *      erro. Foi este que produziu o caso relatado: no banco não havia coluna
 *      nova nenhuma, e o que voltou para a tela foi a "Suporte" que já existia
 *      no Principal.
 *
 * O segundo é o mais caro dos dois, porque nega um requisito óbvio: dois funis
 * precisam poder ter "Fechado", "Suporte" e "Perdido", que são etapas de
 * qualquer pipeline.
 */
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOrCreate: jest.fn() }
}));
jest.mock("../../PipelineServices/ResolverPipelineService", () => ({
  __esModule: true,
  pipelinePadrao: jest.fn(async () => ({ id: 6 })),
  garantirPipelinePadrao: jest.fn(async () => ({ id: 6 }))
}));

import CreateService from "../CreateService";
import Tag from "../../../models/Tag";

const findOrCreate = Tag.findOrCreate as unknown as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  findOrCreate.mockResolvedValue([{ reload: jest.fn(async () => {}) }, true]);
});

const whereDaChamada = () => findOrCreate.mock.calls[0][0].where;
const defaultsDaChamada = () => findOrCreate.mock.calls[0][0].defaults;

describe("o funil da coluna nova", () => {
  it("respeita o funil escolhido", async () => {
    await CreateService({
      name: "Novo lead",
      color: "#682EE3",
      kanban: 1,
      companyId: 1,
      pipelineId: 23
    });

    expect(defaultsDaChamada().pipelineId).toBe(23);
  });

  it("sem funil escolhido, cai no PADRÃO da empresa", async () => {
    await CreateService({
      name: "Novo lead",
      color: "#682EE3",
      kanban: 1,
      companyId: 1
    });

    expect(defaultsDaChamada().pipelineId).toBe(6);
  });

  it("etiqueta comum não pertence a funil nenhum", async () => {
    await CreateService({
      name: "Cliente VIP",
      color: "#682EE3",
      kanban: 0,
      companyId: 1
    });

    expect(defaultsDaChamada().pipelineId).toBeNull();
  });
});

describe("nome repetido entre funis", () => {
  it("o funil entra na BUSCA, não só nos valores padrão", async () => {
    // É esta linha que impede o `findOrCreate` de devolver a coluna homônima
    // do outro quadro. Sem ela, criar "Perdido" no funil Roleta devolvia a
    // "Perdido" do Principal — nada criado, nada avisado.
    await CreateService({
      name: "Perdido",
      color: "#682EE3",
      kanban: 1,
      companyId: 1,
      pipelineId: 23
    });

    expect(whereDaChamada()).toMatchObject({
      name: "Perdido",
      companyId: 1,
      kanban: 1,
      pipelineId: 23
    });
  });

  /*
   * "Suporte" NUNCA é coluna desde 2026-10-17: é a etiqueta da aba Suporte.
   * Quem pedir coluna com esse nome ganha a etiqueta comum, sem funil.
   */
  it('"Suporte" pedida como coluna nasce etiqueta comum', async () => {
    await CreateService({
      name: "Suporte",
      color: "#682EE3",
      kanban: 1,
      companyId: 1,
      pipelineId: 23
    });

    expect(whereDaChamada()).toMatchObject({
      name: "Suporte",
      companyId: 1,
      kanban: 0,
      pipelineId: null
    });
  });

  it("a busca da etiqueta comum procura por funil NULO", async () => {
    // Sem isso ela casaria com uma coluna de Kanban de mesmo nome e cor.
    await CreateService({
      name: "Suporte",
      color: "#682EE3",
      kanban: 0,
      companyId: 1
    });

    expect(whereDaChamada().pipelineId).toBeNull();
  });
});
