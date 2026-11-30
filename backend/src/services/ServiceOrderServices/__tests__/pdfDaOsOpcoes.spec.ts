const findOne = jest.fn();
const create = jest.fn();

jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: {
    findOne: (...a: any[]) => findOne(...a),
    create: (...a: any[]) => create(...a)
  }
}));

const ShowLembretesService = jest.fn();
jest.mock("../lembretesDaOs", () => ({
  ShowLembretesService: (...a: any[]) => ShowLembretesService(...a)
}));

import {
  CHAVE_FOLHA_UNICA,
  clausulaDeAbandono,
  opcoesDoPdfDaOs,
  salvarOpcoesDoPdfDaOs
} from "../pdfDaOsOpcoes";

const linha = (value: string) => ({ value, update: jest.fn(), destroy: jest.fn() });

beforeEach(() => {
  jest.clearAllMocks();
  ShowLembretesService.mockResolvedValue({ abandono: { enabled: false, dias: 90 } });
});

describe("opções do PDF da O.S.", () => {
  it("sem linha, a folha única fica desligada (as outras empresas não mudam)", async () => {
    findOne.mockResolvedValue(null);
    expect(await opcoesDoPdfDaOs(1)).toEqual({ folhaUnica: false, abandonoDias: null });
  });

  it("os dias do abandono só vêm quando a régua o tem ligado", async () => {
    findOne.mockResolvedValue(linha("true"));
    ShowLembretesService.mockResolvedValue({ abandono: { enabled: true, dias: 120 } });
    expect(await opcoesDoPdfDaOs(1)).toEqual({ folhaUnica: true, abandonoDias: 120 });
  });

  it("ligar grava 'true'; desligar apaga a linha", async () => {
    findOne.mockResolvedValue(null);
    await salvarOpcoesDoPdfDaOs(1, { folhaUnica: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ companyId: 1, key: CHAVE_FOLHA_UNICA, value: "true" })
    );

    const l = linha("true");
    findOne.mockResolvedValue(l);
    await salvarOpcoesDoPdfDaOs(1, { folhaUnica: false });
    expect(l.destroy).toHaveBeenCalled();
  });

  it("valor estranho não liga por acidente", async () => {
    findOne.mockResolvedValue(null);
    await salvarOpcoesDoPdfDaOs(1, { folhaUnica: "sim" });
    expect(create).not.toHaveBeenCalled();
  });

  it("a cláusula usa os dias da régua e some sem eles", () => {
    expect(clausulaDeAbandono(90)).toContain("90 dias após o aviso de pronto");
    expect(clausulaDeAbandono(null)).toBe("");
    expect(clausulaDeAbandono(0)).toBe("");
  });
});
