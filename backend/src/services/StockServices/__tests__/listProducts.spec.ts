jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAndCountAll: jest.fn() }
}));
jest.mock("../../../models/StockMovement", () => ({
  __esModule: true,
  default: {}
}));
jest.mock("../../../models/User", () => ({ __esModule: true, default: {} }));

import { Op } from "sequelize";

import { listProducts } from "../ProductServices";
import Product from "../../../models/Product";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 18;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Product.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
});

const whereDaBusca = (): any =>
  mock(Product.findAndCountAll).mock.calls[0][0].where;

const condicoes = (): any[] => whereDaBusca()[Op.or];

const colunaDe = (condicao: any): string =>
  condicao.attribute.args[0].args[0].col;
const procuradoEm = (condicao: any): string => condicao.logic[Op.like];

describe("busca da tela de Estoque", () => {
  it("procura em nome, código, código de barras e categoria", async () => {
    await listProducts({ companyId: EMPRESA, searchParam: "tela" });

    expect(condicoes().map(colunaDe)).toEqual([
      "name",
      "sku",
      "barcode",
      "category"
    ]);
  });

  describe("acento não conta, nos dois sentidos", () => {
    /*
     * O cadastro mistura as duas grafias: dos 95 produtos da Tupã que falam de
     * "botão", 81 estão escritos "BOTAO". Procurando com til, o lojista veria
     * 14 e concluiria que o resto não existe — a busca escondendo o estoque
     * dele mesmo.
     */
    it("termo acentuado vira a forma sem acento", async () => {
      await listProducts({ companyId: EMPRESA, searchParam: "BOTÃO" });

      expect(procuradoEm(condicoes()[0])).toBe("%botao%");
    });

    it("termo sem acento continua igual", async () => {
      await listProducts({ companyId: EMPRESA, searchParam: "botao" });

      expect(procuradoEm(condicoes()[0])).toBe("%botao%");
    });

    it("as duas grafias produzem a MESMA consulta", async () => {
      await listProducts({ companyId: EMPRESA, searchParam: "promoção" });
      const comAcento = procuradoEm(condicoes()[0]);

      jest.clearAllMocks();
      mock(Product.findAndCountAll).mockResolvedValue({ count: 0, rows: [] });
      await listProducts({ companyId: EMPRESA, searchParam: "promocao" });

      expect(procuradoEm(condicoes()[0])).toBe(comAcento);
    });

    it("a coluna também é normalizada — senão só um lado funcionaria", async () => {
      await listProducts({ companyId: EMPRESA, searchParam: "camera" });

      const condicao = condicoes()[0];
      expect(condicao.attribute.fn).toBe("translate");
      expect(condicao.attribute.args[0].fn).toBe("lower");
    });

    it("espaço em volta não entra na busca", async () => {
      await listProducts({ companyId: EMPRESA, searchParam: "  Câmera  " });

      expect(procuradoEm(condicoes()[0])).toBe("%camera%");
    });
  });

  it("sem termo de busca, não monta condição de texto", async () => {
    await listProducts({ companyId: EMPRESA });

    expect(whereDaBusca()[Op.or]).toBeUndefined();
    expect(whereDaBusca().companyId).toBe(EMPRESA);
  });
});
