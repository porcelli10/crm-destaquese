jest.mock("../SincronizarEstoqueService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../StockIntegrationService", () => ({
  __esModule: true,
  buscarIntegracao: jest.fn(),
  PROVIDER_SMARTPOS: "smartpos"
}));
jest.mock("../smartposApi", () => {
  const real = jest.requireActual("../smartposApi");
  return { ...real, listarProdutosSmartpos: jest.fn() };
});
jest.mock("../../../helpers/segredoDeIntegracao", () => ({
  decifrar: jest.fn(() => "segredo")
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import SincronizarComSmartposService from "../SincronizarComSmartposService";
import SincronizarEstoqueService from "../SincronizarEstoqueService";
import { listarProdutosSmartpos } from "../smartposApi";
import { buscarIntegracao } from "../StockIntegrationService";

const mock = (fn: any) => fn as jest.Mock;

const integracao = (extra: any = {}) => ({
  apiKeyId: "id-da-chave",
  apiKeySecret: "cifrado",
  updatePrices: true,
  updateNames: false,
  createMissing: true,
  update: jest.fn(),
  ...extra
});

const produto = (id: number) => ({ id, alphaCode: `A${id}`, name: `Peça ${id}` });

beforeEach(() => {
  jest.clearAllMocks();
  mock(SincronizarEstoqueService).mockResolvedValue({ total: 0 });
});

it("pagina até o totalRecords e entrega tudo ao núcleo com a origem smartpos", async () => {
  mock(buscarIntegracao).mockResolvedValue(integracao());
  mock(listarProdutosSmartpos)
    .mockResolvedValueOnce({ itens: [produto(1), produto(2)], total: 3 })
    .mockResolvedValueOnce({ itens: [produto(3)], total: 3 });

  const resumo = await SincronizarComSmartposService({ companyId: 7 });

  expect(mock(listarProdutosSmartpos)).toHaveBeenCalledTimes(2);
  expect(mock(listarProdutosSmartpos).mock.calls[0][0]).toEqual({
    keyId: "id-da-chave",
    secret: "segredo"
  });

  const chamada = mock(SincronizarEstoqueService).mock.calls[0][0];
  expect(chamada.origem).toBe("smartpos");
  expect(chamada.itens.map((i: any) => i.codigo)).toEqual(["A1", "A2", "A3"]);
  expect(resumo.recebidos).toBe(3);
});

it("falha no meio da paginação: grava o motivo e NÃO chama o núcleo", async () => {
  const registro = integracao();
  mock(buscarIntegracao).mockResolvedValue(registro);
  mock(listarProdutosSmartpos)
    .mockResolvedValueOnce({ itens: [produto(1)], total: 5 })
    .mockRejectedValueOnce({ response: { status: 401 } });

  await expect(
    SincronizarComSmartposService({ companyId: 7 })
  ).rejects.toBeTruthy();

  expect(mock(SincronizarEstoqueService)).not.toHaveBeenCalled();
  expect(registro.update).toHaveBeenCalledWith({
    lastError: expect.stringMatching(/chave/)
  });
});

it("sem a chave completa, recusa antes de chamar a SmartPOS", async () => {
  mock(buscarIntegracao).mockResolvedValue(integracao({ apiKeySecret: null }));

  await expect(
    SincronizarComSmartposService({ companyId: 7 })
  ).rejects.toBeTruthy();
  expect(mock(listarProdutosSmartpos)).not.toHaveBeenCalled();
});
