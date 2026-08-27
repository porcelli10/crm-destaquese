/*
 * Para qual FUNIL o lead da roleta vai.
 *
 * A campanha escolhia só a COLUNA, e o funil vinha de carona — o
 * `SetTicketKanbanColumnService` carimba o funil da coluna de destino. Isso
 * não cobre o caso real medido em 2026-08-27: a Empresa 1 tem um funil
 * "Roleta", criado justamente para receber estes leads, e ele está VAZIO. Sem
 * coluna para escolher, não havia como apontar para lá.
 *
 * O que estes testes travam é a conferência de coerência. Sem ela os dois
 * campos podem discordar em silêncio: quem manda no card é a coluna, então o
 * lead apareceria num quadro com o painel dizendo outro, e o admin só
 * descobriria procurando o card no lugar errado.
 */
jest.mock("../../../models/Roulette", () => ({
  __esModule: true,
  default: { create: jest.fn(), findOne: jest.fn() }
}));
jest.mock("../../../models/RoulettePrize", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []), destroy: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Pipeline", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../database", () => ({
  __esModule: true,
  default: { transaction: jest.fn(async (fn: any) => fn({})) }
}));

import { CreateRouletteService } from "../RouletteAdminServices";
import Roulette from "../../../models/Roulette";
import Tag from "../../../models/Tag";
import Pipeline from "../../../models/Pipeline";

const criar = Roulette.create as unknown as jest.Mock;
const acharRoleta = Roulette.findOne as unknown as jest.Mock;
const acharTag = Tag.findOne as unknown as jest.Mock;
const acharFunil = Pipeline.findOne as unknown as jest.Mock;

const FATIAS = [
  { label: "Brinde", weight: 1, color: "#111", isLose: false, active: true },
  { label: "Não foi dessa vez", weight: 1, color: "#222", isLose: true, active: true }
];

beforeEach(() => {
  jest.clearAllMocks();
  criar.mockResolvedValue({ id: 99 });
  acharRoleta.mockResolvedValue({ id: 99 });
});

describe("o funil escolhido", () => {
  it("é gravado sozinho, sem coluna — o caso do funil vazio", async () => {
    acharFunil.mockResolvedValue({ id: 7, companyId: 1 });

    await CreateRouletteService(
      { name: "Balcão", pipelineId: 7, prizes: FATIAS },
      1
    );

    expect(criar.mock.calls[0][0]).toMatchObject({
      pipelineId: 7,
      tagId: null
    });
  });

  it("precisa ser DA EMPRESA", async () => {
    // Um id solto faria o lead da roleta nascer no funil de outro cliente do
    // CRM — a mesma razão que já escopa a coluna e a conexão.
    acharFunil.mockResolvedValue(null);

    const erro = await CreateRouletteService(
      { pipelineId: 999, prizes: FATIAS },
      1
    ).catch(e => e);

    expect(erro).toMatchObject({ statusCode: 400 });
    expect(criar).not.toHaveBeenCalled();
  });
});

describe("a coluna tem de ser do funil escolhido", () => {
  it("recusa coluna de OUTRO funil", async () => {
    acharFunil.mockResolvedValue({ id: 7, companyId: 1 });
    acharTag.mockResolvedValue({ id: 30, companyId: 1, pipelineId: 6 });

    const erro = await CreateRouletteService(
      { pipelineId: 7, tagId: 30, prizes: FATIAS },
      1
    ).catch(e => e);

    expect(erro).toMatchObject({ statusCode: 400 });
    expect(criar).not.toHaveBeenCalled();
  });

  it("aceita coluna do MESMO funil", async () => {
    acharFunil.mockResolvedValue({ id: 7, companyId: 1 });
    acharTag.mockResolvedValue({ id: 30, companyId: 1, pipelineId: 7 });

    await CreateRouletteService(
      { pipelineId: 7, tagId: 30, prizes: FATIAS },
      1
    );

    expect(criar.mock.calls[0][0]).toMatchObject({ pipelineId: 7, tagId: 30 });
  });

  it("coluna sem funil escolhido continua valendo — é como sempre foi", async () => {
    // Aqui quem decide o funil é a coluna, no `SetTicketKanbanColumnService`.
    acharTag.mockResolvedValue({ id: 30, companyId: 1, pipelineId: 6 });

    await CreateRouletteService({ tagId: 30, prizes: FATIAS }, 1);

    expect(criar.mock.calls[0][0]).toMatchObject({ pipelineId: null, tagId: 30 });
  });
});
