jest.mock("../SincronizarEstoqueService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import AppError from "../../../errors/AppError";
import ReceberEstoqueDoPedrinhoService from "../ReceberEstoqueDoPedrinhoService";
import SincronizarEstoqueService from "../SincronizarEstoqueService";

const mock = (fn: any) => fn as jest.Mock;

const RESUMO = {
  total: 1,
  criados: 0,
  atualizados: 0,
  saldoAjustado: 1,
  semCodigo: 0,
  semNome: 0,
  semQuantidade: 0,
  naoVieram: 0,
  falhas: [],
  simulado: false
};

/** A linha da integração, com o `update` espionável. */
const integracao = (parcial: any = {}) =>
  ({
    id: 7,
    companyId: 18,
    provider: "pedrinho",
    inboundToken: "pdr_abc",
    active: true,
    updatePrices: false,
    createMissing: true,
    update: jest.fn(),
    ...parcial
  } as any);

/** Uma linha CRUA, como o Nextar exporta — é assim que o envio chega. */
const linhaDoNextar = (parcial: any = {}) => ({
  Nome: "BATERIA ALCATEL 19D7",
  "Código": "BTAL001",
  "Preço": "R$ 32,00",
  Estoque: "4",
  "Preço de custo": "R$ 22,00",
  Categoria: "BATERIA",
  Marca: "ORI CHINA",
  ...parcial
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(SincronizarEstoqueService).mockResolvedValue(RESUMO);
});

describe("ReceberEstoqueDoPedrinhoService", () => {
  it("traduz a linha crua do Nextar sem o outro lado mapear nada", async () => {
    /*
     * É o contrato da integração: o PEDRINHO manda o que o Nextar exportou, do
     * jeito que exportou. Se este teste quebrar, quem escreveu o script lá fora
     * passou a precisar renomear coluna — e é aí que o saldo entra na chave
     * errada em silêncio.
     */
    await ReceberEstoqueDoPedrinhoService({
      integracao: integracao(),
      brutos: [linhaDoNextar()]
    });

    const { itens, origem } = mock(SincronizarEstoqueService).mock.calls[0][0];

    expect(origem).toBe("pedrinho");
    expect(itens[0]).toEqual(
      expect.objectContaining({
        codigo: "BTAL001",
        nome: "BATERIA ALCATEL 19D7",
        quantidade: 4,
        precoVenda: 32,
        // "Preço de custo" -> `preco_de_custo`: o alias que faltava.
        precoCusto: 22,
        categoria: "BATERIA",
        marca: "ORI CHINA"
      })
    );
  });

  it("o código com espaço à direita do Nextar não vira produto novo", async () => {
    // "BTIP205      " é como o arquivo real vem. Sem o trim, o produto entraria
    // de novo a cada rodada e o catálogo teria a mesma peça dezenas de vezes.
    await ReceberEstoqueDoPedrinhoService({
      integracao: integracao(),
      brutos: [linhaDoNextar({ "Código": "BTIP205      " })]
    });

    const { itens } = mock(SincronizarEstoqueService).mock.calls[0][0];
    expect(itens[0].codigo).toBe("BTIP205");
  });

  it("coluna de quantidade ausente vira null, e não zero", async () => {
    /*
     * A regra que já pagou uma sincronização inteira (2026-08-18): ausência
     * virando zero zeraria o estoque da loja sem erro em lugar nenhum.
     */
    const { Estoque, ...semEstoque } = linhaDoNextar();

    await ReceberEstoqueDoPedrinhoService({
      integracao: integracao(),
      brutos: [semEstoque]
    });

    const { itens } = mock(SincronizarEstoqueService).mock.calls[0][0];
    expect(itens[0].quantidade).toBeNull();
  });

  it("recusa envio vazio sem carimbar lastSyncAt", async () => {
    const linha = integracao();

    await expect(
      ReceberEstoqueDoPedrinhoService({ integracao: linha, brutos: [] })
    ).rejects.toBeInstanceOf(AppError);

    expect(mock(SincronizarEstoqueService)).not.toHaveBeenCalled();
    // O ponto do teste: a tela não pode dizer "sincronizado agora há pouco"
    // por causa de uma automação quebrada.
    expect(linha.update).not.toHaveBeenCalled();
  });

  it("recusa quando NENHUM item tem código — é mapeamento errado lá fora", async () => {
    await expect(
      ReceberEstoqueDoPedrinhoService({
        integracao: integracao(),
        brutos: [{ Descricao: "TELA A11", Saldo: "3" }]
      })
    ).rejects.toMatchObject({ message: expect.stringMatching(/código/i) });

    expect(mock(SincronizarEstoqueService)).not.toHaveBeenCalled();
  });

  it("recusa corpo que não é lista", async () => {
    await expect(
      ReceberEstoqueDoPedrinhoService({
        integracao: integracao(),
        brutos: undefined as any
      })
    ).rejects.toBeInstanceOf(AppError);
  });

  it("campo ausente no envio cai na configuração salva na tela", async () => {
    await ReceberEstoqueDoPedrinhoService({
      integracao: integracao({ updatePrices: false, createMissing: true }),
      brutos: [linhaDoNextar()]
    });

    expect(mock(SincronizarEstoqueService)).toHaveBeenCalledWith(
      expect.objectContaining({ atualizarPrecos: false, criarNovos: true })
    );
  });

  it("o envio pode sobrepor a configuração quando manda o campo", async () => {
    await ReceberEstoqueDoPedrinhoService({
      integracao: integracao({ updatePrices: false }),
      brutos: [linhaDoNextar()],
      atualizarPrecos: true
    });

    expect(mock(SincronizarEstoqueService)).toHaveBeenCalledWith(
      expect.objectContaining({ atualizarPrecos: true })
    );
  });

  it("grava o resumo da rodada, e a simulação não grava nada", async () => {
    const linha = integracao();

    const resumo = await ReceberEstoqueDoPedrinhoService({
      integracao: linha,
      brutos: [linhaDoNextar()]
    });

    expect(resumo.recebidos).toBe(1);
    expect(linha.update).toHaveBeenCalledWith(
      expect.objectContaining({ lastError: null, lastSyncAt: expect.any(Date) })
    );

    const simulada = integracao();
    await ReceberEstoqueDoPedrinhoService({
      integracao: simulada,
      brutos: [linhaDoNextar()],
      simular: true
    });

    expect(simulada.update).not.toHaveBeenCalled();
  });

  it("recusa lote acima do teto sem chamar o sincronizador", async () => {
    const gigante = Array.from({ length: 20001 }, (_, i) =>
      linhaDoNextar({ "Código": `X${i}` })
    );

    await expect(
      ReceberEstoqueDoPedrinhoService({
        integracao: integracao(),
        brutos: gigante
      })
    ).rejects.toMatchObject({ message: expect.stringMatching(/limite/i) });

    expect(mock(SincronizarEstoqueService)).not.toHaveBeenCalled();
  });
});
