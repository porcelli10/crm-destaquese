/*
 * Na loja de um computador só, o Aceitar escolhe quem atende e a resposta
 * digitada no painel passa a ser creditada a essa pessoa, e não ao login do
 * balcão. Errar para um lado credita ao atendente errado; errar para o outro
 * credita a um usuário de outra empresa — por isso o dono é conferido.
 */
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import AutorDaRespostaNoPainelService from "../AutorDaRespostaNoPainelService";
import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import User from "../../../models/User";

const lerSetting = ListSettingsServiceOne as unknown as jest.Mock;
const contarUsuario = (User as any).count as jest.Mock;

const ticket = (userId: number | null) => ({ id: 7, userId } as any);

describe("AutorDaRespostaNoPainelService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    contarUsuario.mockResolvedValue(1);
  });

  it("ligado: a resposta é do dono do atendimento, não do login do balcão", async () => {
    lerSetting.mockResolvedValue({ value: "enabled" });

    const autor = await AutorDaRespostaNoPainelService(ticket(40), 12, 9);

    expect(autor).toEqual({ origin: "user", userId: 40 });
    expect(contarUsuario).toHaveBeenCalledWith({
      where: { id: 40, companyId: 9 }
    });
  });

  it("desligado: continua sendo de quem está logado", async () => {
    lerSetting.mockResolvedValue({ value: "disabled" });

    const autor = await AutorDaRespostaNoPainelService(ticket(40), 12, 9);

    expect(autor).toEqual({ origin: "user", userId: 12 });
  });

  it("ausente vale desligado", async () => {
    lerSetting.mockResolvedValue(undefined);

    const autor = await AutorDaRespostaNoPainelService(ticket(40), 12, 9);

    expect(autor.userId).toBe(12);
  });

  it("sem dono ou dono = logado: nem consulta o interruptor", async () => {
    expect((await AutorDaRespostaNoPainelService(ticket(null), 12, 9)).userId).toBe(12);
    expect((await AutorDaRespostaNoPainelService(ticket(12), 12, 9)).userId).toBe(12);
    expect(lerSetting).not.toHaveBeenCalled();
  });

  it("dono de OUTRA empresa não é creditado", async () => {
    lerSetting.mockResolvedValue({ value: "enabled" });
    contarUsuario.mockResolvedValue(0);

    const autor = await AutorDaRespostaNoPainelService(ticket(99), 12, 9);

    expect(autor.userId).toBe(12);
  });

  it("nunca lança: falha ao consultar vale o logado", async () => {
    lerSetting.mockRejectedValue(new Error("banco fora"));

    const autor = await AutorDaRespostaNoPainelService(ticket(40), 12, 9);

    expect(autor).toEqual({ origin: "user", userId: 12 });
  });
});
