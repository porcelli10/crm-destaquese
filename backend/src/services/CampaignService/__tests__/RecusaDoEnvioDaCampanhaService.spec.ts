jest.mock("../../../models/CampaignShipping", () => ({
  __esModule: true,
  default: { update: jest.fn() }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() }
}));

import { Op } from "sequelize";
import CampaignShipping from "../../../models/CampaignShipping";
import RecusaDoEnvioDaCampanhaService from "../RecusaDoEnvioDaCampanhaService";

const update = CampaignShipping.update as jest.Mock;

describe("RecusaDoEnvioDaCampanhaService", () => {
  beforeEach(() => update.mockReset());

  it("tira o entregue e marca falha com o motivo, só em envio ainda não falhado", async () => {
    update.mockResolvedValue([1]);
    const n = await RecusaDoEnvioDaCampanhaService("wamid.X", "conta sem pagamento");
    expect(n).toBe(1);
    const [campos, opcoes] = update.mock.calls[0];
    expect(campos.deliveredAt).toBeNull();
    expect(campos.failedAt).toBeInstanceOf(Date);
    expect(campos.failureReason).toBe("conta sem pagamento");
    expect(opcoes.where.messageId).toBe("wamid.X");
    expect(opcoes.where.failedAt).toEqual({ [Op.is]: null });
  });

  it("sem motivo no payload grava um texto padrão", async () => {
    update.mockResolvedValue([1]);
    await RecusaDoEnvioDaCampanhaService("wamid.X", null);
    expect(update.mock.calls[0][0].failureReason).toMatch(/Recusada pela Meta/);
  });

  it("nunca lança", async () => {
    update.mockRejectedValue(new Error("banco fora"));
    await expect(RecusaDoEnvioDaCampanhaService("wamid.X", "x")).resolves.toBe(0);
  });

  it("sem id não consulta", async () => {
    expect(await RecusaDoEnvioDaCampanhaService("", "x")).toBe(0);
    expect(update).not.toHaveBeenCalled();
  });
});
