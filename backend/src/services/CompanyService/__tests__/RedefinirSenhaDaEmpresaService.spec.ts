jest.mock("../../../models/Company", () => ({ __esModule: true, default: { findByPk: jest.fn() } }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: { findOne: jest.fn() } }));

import Company from "../../../models/Company";
import User from "../../../models/User";
import RedefinirSenhaDaEmpresaService, { gerarSenhaTemporaria } from "../RedefinirSenhaDaEmpresaService";

describe("RedefinirSenhaDaEmpresaService", () => {
  it("troca a senha do admin, força a troca e derruba as sessões", async () => {
    (Company.findByPk as jest.Mock).mockResolvedValue({ id: 7, name: "Loja" });
    const admin = { email: "a@loja.com", name: "Loja", tokenVersion: 2, update: jest.fn() };
    (User.findOne as jest.Mock).mockResolvedValue(admin);
    const r = await RedefinirSenhaDaEmpresaService(7);
    expect(r.email).toBe("a@loja.com");
    expect(r.senha).toHaveLength(10);
    expect(admin.update).toHaveBeenCalledWith({ password: r.senha, mustChangePassword: true, tokenVersion: 3 });
  });

  it("empresa sem admin é recusada", async () => {
    (Company.findByPk as jest.Mock).mockResolvedValue({ id: 7 });
    (User.findOne as jest.Mock).mockResolvedValue(null);
    await expect(RedefinirSenhaDaEmpresaService(7)).rejects.toMatchObject({ statusCode: 400 });
  });

  it("senha temporária sem caracteres ambíguos", () => {
    for (let i = 0; i < 50; i++) expect(gerarSenhaTemporaria()).toMatch(/^[a-km-np-zA-HJ-NP-Z2-9]{10}$/);
  });
});
