jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/StockMovement", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));

import { createProduct } from "../ProductServices";
import Product from "../../../models/Product";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Product.findOne).mockResolvedValue(null);
  mock(Product.create).mockImplementation(async (v: any) => v);
});

const gravado = (): any => mock(Product.create).mock.calls[0][0];

describe("createProduct — campos numéricos do formulário", () => {
  it("mínimo em branco vira 0 (o caso da empresa 74: 'Conector V8')", async () => {
    await createProduct(
      { name: "Conector V8", costPrice: "50", salePrice: "120", minStock: "" },
      74
    );
    expect(gravado()).toMatchObject({ costPrice: 50, salePrice: 120, minStock: 0 });
  });

  it("custo e venda em branco também viram 0", async () => {
    await createProduct({ name: "Peça", costPrice: "", salePrice: " ", minStock: "2" }, 1);
    expect(gravado()).toMatchObject({ costPrice: 0, salePrice: 0, minStock: 2 });
  });

  it("aceita vírgula decimal", async () => {
    await createProduct({ name: "Peça", costPrice: "12,5" }, 1);
    expect(gravado().costPrice).toBe(12.5);
  });

  it("campo ausente não é inventado", async () => {
    await createProduct({ name: "Peça" }, 1);
    expect(gravado()).not.toHaveProperty("minStock");
  });

  it("texto que não é número é recusado com a frase, sem gravar", async () => {
    const erro = await createProduct({ name: "Peça", salePrice: "abc" }, 1).catch(e => e);
    expect(erro.message).toMatch(/precisam ser números/);
    expect(Product.create).not.toHaveBeenCalled();
  });
});
