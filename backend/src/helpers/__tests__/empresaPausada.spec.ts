const findByPk = jest.fn();
jest.mock("../../models/Company", () => ({ __esModule: true, default: { findByPk: (...a: any[]) => findByPk(...a) } }));

import {
  empresaEstaPausada,
  esquecerSituacaoDaEmpresa,
  podeSerPausada
} from "../empresaPausada";

describe("empresaPausada", () => {
  beforeEach(() => {
    findByPk.mockReset();
    [1, 9, 10, 11].forEach(esquecerSituacaoDaEmpresa);
  });

  it("a empresa administradora nunca é pausada, nem consulta o banco", async () => {
    expect(podeSerPausada(1)).toBe(false);
    expect(await empresaEstaPausada(1)).toBe(false);
    expect(findByPk).not.toHaveBeenCalled();
  });

  it("status false = pausada; true = ativa", async () => {
    findByPk.mockResolvedValueOnce({ id: 9, status: false });
    expect(await empresaEstaPausada(9)).toBe(true);
    findByPk.mockResolvedValueOnce({ id: 10, status: true });
    expect(await empresaEstaPausada(10)).toBe(false);
  });

  it("guarda a resposta, e esquecer força nova consulta", async () => {
    findByPk.mockResolvedValue({ id: 9, status: false });
    await empresaEstaPausada(9);
    await empresaEstaPausada(9);
    expect(findByPk).toHaveBeenCalledTimes(1);
    esquecerSituacaoDaEmpresa(9);
    findByPk.mockResolvedValue({ id: 9, status: true });
    expect(await empresaEstaPausada(9)).toBe(false);
    expect(findByPk).toHaveBeenCalledTimes(2);
  });

  it("falha ao consultar não desloga ninguém", async () => {
    findByPk.mockRejectedValueOnce(new Error("banco fora"));
    expect(await empresaEstaPausada(11)).toBe(false);
  });

  it("sem empresa no token não consulta", async () => {
    expect(await empresaEstaPausada(undefined)).toBe(false);
    expect(findByPk).not.toHaveBeenCalled();
  });
});
