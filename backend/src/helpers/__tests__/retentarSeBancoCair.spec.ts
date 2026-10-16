jest.mock("../../utils/logger", () => ({
  logger: { warn: jest.fn(), error: jest.fn(), info: jest.fn() }
}));

import { retentarSeBancoCair, ehBancoForaDoAr } from "../retentarSeBancoCair";

const semEspera = [0, 0, 0];

const erroDeConexao = () =>
  Object.assign(new Error("getaddrinfo ENOTFOUND postgres"), {
    name: "SequelizeHostNotFoundError"
  });

describe("ehBancoForaDoAr", () => {
  it("reconhece o banco inalcançável", () => {
    expect(ehBancoForaDoAr(erroDeConexao())).toBe(true);
    expect(
      ehBancoForaDoAr({ name: "SequelizeConnectionRefusedError", message: "" })
    ).toBe(true);
    expect(ehBancoForaDoAr(new Error("connect ECONNREFUSED 10.0.0.1:5432"))).toBe(true);
  });

  it("não confunde erro de DADO com banco fora", () => {
    expect(
      ehBancoForaDoAr({
        name: "SequelizeUniqueConstraintError",
        message: "duplicate key"
      })
    ).toBe(false);
    expect(ehBancoForaDoAr(new Error("null value in column"))).toBe(false);
  });
});

describe("retentarSeBancoCair", () => {
  it("repete enquanto o banco está fora e devolve quando volta", async () => {
    const fn = jest
      .fn()
      .mockRejectedValueOnce(erroDeConexao())
      .mockRejectedValueOnce(erroDeConexao())
      .mockResolvedValue("ok");

    await expect(retentarSeBancoCair("t", fn, semEspera)).resolves.toBe("ok");
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it("erro que não é de conexão sobe na primeira, sem repetir", async () => {
    const fn = jest.fn().mockRejectedValue(new Error("null value in column"));
    await expect(retentarSeBancoCair("t", fn, semEspera)).rejects.toThrow(
      "null value"
    );
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("desiste depois das esperas e devolve o último erro", async () => {
    const fn = jest.fn().mockRejectedValue(erroDeConexao());
    await expect(retentarSeBancoCair("t", fn, semEspera)).rejects.toThrow(
      "ENOTFOUND"
    );
    expect(fn).toHaveBeenCalledTimes(4);
  });
});
