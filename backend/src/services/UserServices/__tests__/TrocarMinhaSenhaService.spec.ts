jest.mock("../../../models/User", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));

import User from "../../../models/User";
import TrocarMinhaSenhaService from "../TrocarMinhaSenhaService";

const findByPk = User.findByPk as jest.Mock;

const usuario = (mustChangePassword: boolean, senha = "padrao123") => ({
  mustChangePassword,
  checkPassword: jest.fn(async (s: string) => s === senha),
  update: jest.fn()
});

describe("TrocarMinhaSenhaService", () => {
  it("primeiro acesso troca sem pedir a senha atual e tira a marca", async () => {
    const u = usuario(true);
    findByPk.mockResolvedValue(u);
    await TrocarMinhaSenhaService({ userId: 1, novaSenha: "nova-senha-1" });
    expect(u.update).toHaveBeenCalledWith({ password: "nova-senha-1", mustChangePassword: false });
  });

  it("recusa a mesma senha padrão", async () => {
    findByPk.mockResolvedValue(usuario(true));
    await expect(TrocarMinhaSenhaService({ userId: 1, novaSenha: "padrao123" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("recusa senha curta", async () => {
    findByPk.mockResolvedValue(usuario(true));
    await expect(TrocarMinhaSenhaService({ userId: 1, novaSenha: "123" })).rejects.toMatchObject({ statusCode: 400 });
  });

  it("fora do primeiro acesso exige a senha atual certa", async () => {
    const u = usuario(false);
    findByPk.mockResolvedValue(u);
    await expect(TrocarMinhaSenhaService({ userId: 1, novaSenha: "nova-senha-1" })).rejects.toMatchObject({ statusCode: 400 });
    await expect(
      TrocarMinhaSenhaService({ userId: 1, novaSenha: "nova-senha-1", senhaAtual: "errada" })
    ).rejects.toMatchObject({ statusCode: 400 });
    await TrocarMinhaSenhaService({ userId: 1, novaSenha: "nova-senha-1", senhaAtual: "padrao123" });
    expect(u.update).toHaveBeenCalled();
  });
});
