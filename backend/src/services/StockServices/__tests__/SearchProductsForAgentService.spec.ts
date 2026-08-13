jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

import { Op } from "sequelize";

import SearchProductsForAgentService from "../SearchProductsForAgentService";
import Product from "../../../models/Product";
import Whatsapp from "../../../models/Whatsapp";
import AppError from "../../../errors/AppError";

const mock = (fn: any) => fn as jest.Mock;

const CONEXAO = 9;
const EMPRESA = 5;

const produto = (extra: any = {}) => ({
  name: "Tela iPhone 11 (original)",
  sku: "TL11",
  unit: "UN",
  salePrice: 389.9,
  stock: 3,
  type: "peca",
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({ id: CONEXAO, companyId: EMPRESA });
  mock(Product.findAll).mockResolvedValue([produto()]);
});

describe("o que o agente recebe", () => {
  it("nome, preço e disponibilidade — sem o saldo exato", async () => {
    /*
     * "Temos 3 unidades" convida o cliente a pedir para separar e expõe
     * informação de negócio. O padrão responde o que ele perguntou: tem ou
     * não tem.
     */
    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela iphone 11"
    });

    expect(r[0]).toEqual({
      name: "Tela iPhone 11 (original)",
      sku: "TL11",
      unit: "UN",
      price: 389.9,
      available: true
    });
    expect(r[0]).not.toHaveProperty("quantity");
  });

  it("o saldo sai quando explicitamente pedido", async () => {
    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      quantidade: true
    });

    expect(r[0].quantity).toBe(3);
  });

  it("saldo zero é indisponível", async () => {
    mock(Product.findAll).mockResolvedValue([produto({ stock: 0 })]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela"
    });

    expect(r[0].available).toBe(false);
  });

  it("serviço está sempre disponível — mão de obra não acaba", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ name: "Troca de tela", type: "servico", stock: 0 })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "troca"
    });

    expect(r[0].available).toBe(true);
    expect(r[0]).not.toHaveProperty("quantity");
  });

  it("serviço não expõe saldo nem quando pedido", async () => {
    mock(Product.findAll).mockResolvedValue([
      produto({ type: "servico", stock: 0 })
    ]);

    const r = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "troca",
      quantidade: true
    });

    expect(r[0]).not.toHaveProperty("quantity");
  });
});

describe("a busca casa como o cliente escreve", () => {
  const termosDaBusca = () => {
    const where: any = mock(Product.findAll).mock.calls[0][0].where;
    return where[Op.and];
  };

  it("todos os termos precisam bater, em qualquer ordem", async () => {
    /*
     * Um ILIKE da frase inteira acharia "Tela iPhone 11 Original" mas não
     * "iPhone 11 — tela original". O cliente não escreve como o cadastro.
     */
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela iphone 11"
    });

    const grupos = termosDaBusca();
    expect(grupos).toHaveLength(3);
  });

  it("cada termo procura em nome, código e categoria", async () => {
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "bateria" });

    const [grupo] = termosDaBusca();
    const campos = grupo[Op.or].map((c: any) => Object.keys(c)[0]);
    expect(campos).toEqual(["name", "sku", "category"]);
  });

  it("espaços a mais não viram termo vazio", async () => {
    // Termo vazio casaria com tudo e devolveria o catálogo inteiro.
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "  tela   iphone  "
    });

    expect(termosDaBusca()).toHaveLength(2);
  });

  it("quem tem em estoque aparece primeiro", async () => {
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].order).toEqual([
      ["stock", "DESC"],
      ["name", "ASC"]
    ]);
  });

  it("produto inativo não aparece", async () => {
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].where.active).toBe(true);
  });
});

describe("busca vazia é erro, não lista vazia", () => {
  it("sem termo, recusa", async () => {
    /*
     * Devolver [] faria o agente dizer "não temos" para uma pergunta que ele
     * nunca chegou a fazer. "Não encontrei" e "não perguntei direito" são
     * coisas diferentes.
     */
    const erro = await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "   "
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(erro.statusCode).toBe(400);
    expect(Product.findAll).not.toHaveBeenCalled();
  });
});

describe("isolamento entre lojas", () => {
  it("a empresa vem da CONEXÃO, nunca do chamador", async () => {
    // É o que impede o token de uma loja ler o catálogo de outra.
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].where.companyId).toBe(EMPRESA);
    expect(mock(Whatsapp.findByPk).mock.calls[0][0]).toBe(CONEXAO);
  });

  it("conexão inexistente dá 404 e não consulta produto", async () => {
    mock(Whatsapp.findByPk).mockResolvedValue(null);

    const erro = await SearchProductsForAgentService({
      whatsappId: 999,
      q: "tela"
    }).catch(e => e);

    expect(erro).toBeInstanceOf(AppError);
    expect(Product.findAll).not.toHaveBeenCalled();
  });
});

describe("tamanho da resposta", () => {
  it("no máximo 10 por padrão", async () => {
    // Resposta gigante infla o prompt do agente sem ajudar o cliente.
    await SearchProductsForAgentService({ whatsappId: CONEXAO, q: "tela" });

    expect(mock(Product.findAll).mock.calls[0][0].limit).toBe(10);
  });

  it("o teto de 25 não se ultrapassa nem pedindo", async () => {
    await SearchProductsForAgentService({
      whatsappId: CONEXAO,
      q: "tela",
      limit: 500
    });

    expect(mock(Product.findAll).mock.calls[0][0].limit).toBe(25);
  });
});
