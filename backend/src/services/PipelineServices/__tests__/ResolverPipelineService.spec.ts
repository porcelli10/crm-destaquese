/*
 * LER qual é o funil e GARANTIR que existe um são perguntas diferentes, e a
 * diferença é a razão de haver duas funções.
 *
 * `pipelinePadrao` é leitura pura: abrir o Kanban numa empresa que não usa o
 * recurso não pode fazer nascer um "Principal" do nada.
 *
 * `garantirPipelinePadrao` é para quem vai CRIAR coluna — à mão ou por modelo.
 * A coluna não existe fora de um funil, então materializá-lo faz parte do ato.
 *
 * Sem essa segunda função, as 7 empresas que nunca montaram quadro (medido em
 * 2026-08-27) não tinham saída: o modelo respondia ERR_PIPELINE_NOT_FOUND e a
 * coluna criada à mão nascia com `pipelineId` nulo — invisível em todo quadro,
 * e sem erro nenhum na tela.
 */
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findOrCreate: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import {
  pipelinePadrao,
  garantirPipelinePadrao
} from "../ResolverPipelineService";
import Pipeline from "../../../models/Pipeline";

const achar = Pipeline.findOne as unknown as jest.Mock;
const acharOuCriar = Pipeline.findOrCreate as unknown as jest.Mock;

const EMPRESA = 28;

describe("garantirPipelinePadrao", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("devolve o funil que já existe, sem criar nada", async () => {
    achar.mockResolvedValue({ id: 12, name: "Principal" });

    const funil = await garantirPipelinePadrao(EMPRESA);

    expect(funil.id).toBe(12);
    expect(acharOuCriar).not.toHaveBeenCalled();
  });

  it('cria "Principal" na empresa que nunca montou quadro', async () => {
    achar.mockResolvedValue(null);
    acharOuCriar.mockResolvedValue([{ id: 30, name: "Principal" }, true]);

    const funil = await garantirPipelinePadrao(EMPRESA);

    expect(funil.id).toBe(30);
    expect(acharOuCriar).toHaveBeenCalledTimes(1);

    const argumentos = acharOuCriar.mock.calls[0][0];
    // O nome é o MESMO que a migração de 2026-08-26 semeou. Um funil chamado
    // diferente só na empresa nova não teria explicação depois.
    expect(argumentos.where).toEqual({ companyId: EMPRESA, name: "Principal" });
    // A busca do `findOrCreate` casa o índice único (companyId, name) — é ele
    // que impede dois "Principal" quando dois cliques chegam juntos.
    expect(argumentos.defaults.position).toBe(0);
    expect(argumentos.defaults.companyId).toBe(EMPRESA);
  });

  it("pipelinePadrao continua SEM criar — ler não é escrever", async () => {
    achar.mockResolvedValue(null);

    expect(await pipelinePadrao(EMPRESA)).toBeNull();
    expect(acharOuCriar).not.toHaveBeenCalled();
  });
});
