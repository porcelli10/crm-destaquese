jest.mock("../minhaLojaConectadaApi", () => ({
  __esModule: true,
  consultarProdutoPorRef: jest.fn(),
  motivoDoErro: (e: any) => e?.message || "falhou"
}));
jest.mock("../MoveStockService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../StockIntegrationService", () => ({
  __esModule: true,
  buscarIntegracao: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import ConsultarOutrasUnidadesService, {
  VALIDADE_EM_SEGUNDOS
} from "../ConsultarOutrasUnidadesService";
import { consultarProdutoPorRef } from "../minhaLojaConectadaApi";
import MoveStockService from "../MoveStockService";
import { buscarIntegracao } from "../StockIntegrationService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 18;

/** A resposta real do endpoint de detalhe (Tigrecell Paulínia, 2026-08-18). */
const DETALHE_REAL = {
  id: 70,
  referencia: "000070",
  descricao: "PLACA DE CARGA NOTE 8 (183)",
  medida: "UN",
  preco_venda: "25.00",
  disponivel: 3,
  disponivel_outras_unidades: 8,
  disponibilidade: [{ unidade: "Tigre Cell", qtde: 8 }],
  estoque_minimo: 0
};

const produto = (extra: any = {}): any => ({
  id: 70,
  sku: "000070",
  stock: 3,
  type: "peca",
  stockOtherUnits: null,
  stockOtherUnitsAt: null,
  update: jest.fn(),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(buscarIntegracao).mockResolvedValue({
    active: true,
    baseUrl: "https://loja.minhalojaconectada.net.br",
    token: "abc"
  });
  mock(consultarProdutoPorRef).mockResolvedValue(DETALHE_REAL);
  mock(MoveStockService).mockResolvedValue({ ok: true });
});

describe("ConsultarOutrasUnidadesService", () => {
  it("separa o saldo local do das outras unidades", async () => {
    const p = produto();

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: p
    });

    expect(r.consultado).toBe(true);
    expect(r.local).toBe(3);
    expect(r.outras).toBe(8);
    expect(r.detalhe).toEqual([{ unidade: "Tigre Cell", quantidade: 8 }]);
  });

  it("grava a outra unidade em coluna própria, sem tocar em `stock`", async () => {
    /*
     * `stock` só muda por `MoveStockService` — é a regra do projeto. Um
     * `update` que mexesse nele aqui deixaria o razão sem a linha que explica
     * o número.
     */
    const p = produto();

    await ConsultarOutrasUnidadesService({ companyId: EMPRESA, product: p });

    const gravado = p.update.mock.calls[0][0];
    expect(gravado.stockOtherUnits).toBe(8);
    expect(gravado.stockOtherUnitsAt).toBeInstanceOf(Date);
    expect(gravado).not.toHaveProperty("stock");
  });

  it("o saldo local vem de carona e entra como AJUSTE", async () => {
    const p = produto({ stock: 1 });

    await ConsultarOutrasUnidadesService({ companyId: EMPRESA, product: p });

    expect(mock(MoveStockService)).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: EMPRESA,
        productId: 70,
        type: "ajuste",
        quantity: 3
      })
    );
  });

  it("NUNCA soma as duas quantidades", async () => {
    const p = produto({ stock: 3 });

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: p
    });

    // 3 + 8 = 11 não aparece em lugar nenhum, nem no ajuste do saldo local.
    expect(r.local).toBe(3);
    expect(mock(MoveStockService).mock.calls[0][0].quantity).toBe(3);
  });

  it("dentro da validade, responde do banco sem gastar chamada", async () => {
    /*
     * O teto da API é 60 chamadas por minuto para o token todo. Sem cache, uma
     * conversa agitada gastaria a cota sozinha e derrubaria a sincronização do
     * saldo local junto.
     */
    const p = produto({
      stockOtherUnits: 8,
      stockOtherUnitsAt: new Date(Date.now() - 10 * 1000)
    });

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: p
    });

    expect(mock(consultarProdutoPorRef)).not.toHaveBeenCalled();
    expect(r.consultado).toBe(false);
    expect(r.motivo).toBe("cache");
    expect(r.outras).toBe(8);
  });

  it("passada a validade, pergunta de novo", async () => {
    const p = produto({
      stockOtherUnits: 8,
      stockOtherUnitsAt: new Date(Date.now() - (VALIDADE_EM_SEGUNDOS + 5) * 1000)
    });

    await ConsultarOutrasUnidadesService({ companyId: EMPRESA, product: p });

    expect(mock(consultarProdutoPorRef)).toHaveBeenCalled();
  });

  it("`forcar` ignora o cache — é o botão da tela", async () => {
    const p = produto({
      stockOtherUnits: 8,
      stockOtherUnitsAt: new Date()
    });

    await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: p,
      forcar: true
    });

    expect(mock(consultarProdutoPorRef)).toHaveBeenCalled();
  });

  it("falha da API não derruba a resposta ao cliente", async () => {
    /*
     * Um 429 (cota estourada) virando exceção seria silêncio no WhatsApp: o
     * saldo local já responde "tem ou não tem", e a outra unidade é um extra.
     */
    mock(consultarProdutoPorRef).mockRejectedValue(new Error("429"));
    const p = produto({ stockOtherUnits: 5, stockOtherUnitsAt: new Date(0) });

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: p
    });

    expect(r.motivo).toBe("falhou");
    expect(r.outras).toBe(5); // o último número conhecido, com a data ao lado
    expect(p.update).not.toHaveBeenCalled();
  });

  it("produto que não existe lá devolve `nao_encontrado`, e não zero", async () => {
    // "Não achei" e "não tem" pedem respostas diferentes ao cliente.
    mock(consultarProdutoPorRef).mockResolvedValue(null);

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: produto()
    });

    expect(r.motivo).toBe("nao_encontrado");
    expect(r.outras).toBeNull();
  });

  it("sem integração, não inventa e não chama nada", async () => {
    mock(buscarIntegracao).mockResolvedValue(null);

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: produto()
    });

    expect(r.motivo).toBe("sem_integracao");
    expect(r.outras).toBeNull();
    expect(mock(consultarProdutoPorRef)).not.toHaveBeenCalled();
  });

  it("integração desligada é tratada como ausente", async () => {
    mock(buscarIntegracao).mockResolvedValue({
      active: false,
      baseUrl: "https://x",
      token: "abc"
    });

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: produto()
    });

    expect(r.motivo).toBe("sem_integracao");
  });

  it("produto sem código não tem como ser perguntado", async () => {
    // O detalhe é consultado por `ref`. Mesma razão do item pulado na
    // sincronização.
    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: produto({ sku: null })
    });

    expect(r.motivo).toBe("sem_codigo");
    expect(mock(consultarProdutoPorRef)).not.toHaveBeenCalled();
  });

  it("serviço não recebe ajuste de saldo", async () => {
    await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: produto({ type: "servico" })
    });

    expect(mock(MoveStockService)).not.toHaveBeenCalled();
  });

  it("falhar no ajuste do saldo local não apaga a resposta pedida", async () => {
    mock(MoveStockService).mockRejectedValue(new Error("banco fora"));

    const r = await ConsultarOutrasUnidadesService({
      companyId: EMPRESA,
      product: produto()
    });

    expect(r.outras).toBe(8);
  });
});
