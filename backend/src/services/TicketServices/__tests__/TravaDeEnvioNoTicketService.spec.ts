jest.mock("../../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../AutorDaRespostaNoPainelService", () => ({
  __esModule: true,
  CHAVE_ESCOLHER_ATENDENTE: "escolherAtendenteAoAceitar",
  default: jest.fn()
}));

import User from "../../../models/User";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import TravaDeEnvioNoTicketService from "../TravaDeEnvioNoTicketService";

const findByPk = User.findByPk as jest.Mock;
const setting = ListSettingsServiceOne as jest.Mock;

describe("TravaDeEnvioNoTicketService", () => {
  beforeEach(() => {
    findByPk.mockReset().mockResolvedValue({ name: "Ana" });
    setting.mockReset().mockImplementation(async ({ key }: any) =>
      key === "travarAtendimentoDeOutro" ? { value: "enabled" } : null
    );
  });

  it("recusa escrever no atendimento aceito por outra pessoa", async () => {
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: 5, status: "open" } as any, 2, 9)
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it("admin escreve direto no atendimento de outra pessoa", async () => {
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: 5, status: "open" } as any, 2, 9, "admin")
    ).resolves.toBeUndefined();
  });

  it("empresa com a trava desligada deixa escrever", async () => {
    setting.mockImplementation(async ({ key }: any) =>
      key === "travarAtendimentoDeOutro" ? { value: "disabled" } : null
    );
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: 5, status: "open" } as any, 2, 9)
    ).resolves.toBeUndefined();
  });

  it("deixa o dono escrever", async () => {
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: 2, status: "open" } as any, 2, 9)
    ).resolves.toBeUndefined();
  });

  it("deixa escrever no atendimento sem dono", async () => {
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: null, status: "pending" } as any, 2, 9)
    ).resolves.toBeUndefined();
  });

  it("libera com 'Escolher o atendente ao aceitar' ligado (login do balcão)", async () => {
    setting.mockImplementation(async () => ({ value: "enabled" }));
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: 5, status: "open" } as any, 2, 9)
    ).resolves.toBeUndefined();
  });

  it("não olha atendimento finalizado", async () => {
    await expect(
      TravaDeEnvioNoTicketService({ id: 1, userId: 5, status: "closed" } as any, 2, 9)
    ).resolves.toBeUndefined();
  });
});
