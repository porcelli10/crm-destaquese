jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import { criarOsPeloAgenteLigado } from "../criarOsPeloAgente";
import Setting from "../../../models/Setting";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe("criarOsPeloAgenteLigado", () => {
  it("ligado só quando o Setting vale 'true'", async () => {
    mock(Setting.findOne).mockResolvedValue({ value: "true" });
    expect(await criarOsPeloAgenteLigado(1)).toBe(true);
  });

  it("desligado por padrão (sem Setting)", async () => {
    mock(Setting.findOne).mockResolvedValue(null);
    expect(await criarOsPeloAgenteLigado(1)).toBe(false);
  });

  it("qualquer valor ≠ 'true' é desligado", async () => {
    mock(Setting.findOne).mockResolvedValue({ value: "false" });
    expect(await criarOsPeloAgenteLigado(1)).toBe(false);
  });
});
