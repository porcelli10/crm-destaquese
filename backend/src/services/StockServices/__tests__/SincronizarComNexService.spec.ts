jest.mock("../coletarDoNex", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../SincronizarEstoqueService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../StockIntegrationService", () => ({
  __esModule: true,
  buscarIntegracao: jest.fn(),
  PROVIDER_NEX: "nex"
}));
jest.mock("../../../helpers/segredoDeIntegracao", () => ({
  decifrar: jest.fn(() => "senha")
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import coletarDoNex from "../coletarDoNex";
import SincronizarComNexService from "../SincronizarComNexService";
import SincronizarEstoqueService from "../SincronizarEstoqueService";
import { buscarIntegracao } from "../StockIntegrationService";

const mock = (fn: any) => fn as jest.Mock;

const integracao = (extra: any = {}) => ({
  nexEmail: "loja@nex.com",
  nexPassword: "cifrada",
  updatePrices: false,
  updateNames: false,
  createMissing: true,
  update: jest.fn(),
  ...extra
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(coletarDoNex).mockResolvedValue({ itens: [], paginas: 1, recebidos: 0 });
  mock(SincronizarEstoqueService).mockResolvedValue({
    total: 0,
    criados: 0,
    atualizados: 0
  });
});

/*
 * A flag `updateNames` existia na tabela desde 27/08 e o Minha Loja Conectada
 * a repassava — o Nex NÃO. Foi por isso que a Alfa renomeou 274 conectores no
 * Nex ("C-C FLEX" → "DOCK CARGA") e o CRM ficou com o nome velho mesmo se
 * alguém ligasse a chave. Ver o caso em `SincronizarEstoqueService.spec.ts`.
 */
describe("o Nex repassa a flag de nome ao núcleo", () => {
  it("ligada, chega como atualizarNomes: true", async () => {
    mock(buscarIntegracao).mockResolvedValue(integracao({ updateNames: true }));

    await SincronizarComNexService({ companyId: 33 });

    expect(mock(SincronizarEstoqueService)).toHaveBeenCalledWith(
      expect.objectContaining({ origem: "nex", atualizarNomes: true })
    );
  });

  it("desligada (ou nula, nas integrações antigas) chega como false", async () => {
    mock(buscarIntegracao).mockResolvedValue(integracao({ updateNames: null }));

    await SincronizarComNexService({ companyId: 33 });

    expect(mock(SincronizarEstoqueService)).toHaveBeenCalledWith(
      expect.objectContaining({ atualizarNomes: false })
    );
  });
});
