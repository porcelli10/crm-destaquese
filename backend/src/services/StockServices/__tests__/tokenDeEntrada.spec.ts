jest.mock("../../../models/StockIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../minhaLojaConectadaApi", () => ({
  __esModule: true,
  normalizarBaseUrl: (url: string) => url
}));

import StockIntegration from "../../../models/StockIntegration";
import {
  buscarPorTokenDeEntrada,
  gerarTokenDeEntrada,
  PROVIDER_PEDRINHO
} from "../StockIntegrationService";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  mock(StockIntegration.findOne).mockResolvedValue(null);
});

describe("token de entrada do PEDRINHO", () => {
  it("nasce com o prefixo pdr_ e comprimento de 32 bytes em hex", () => {
    const token = gerarTokenDeEntrada();

    // O prefixo é o que torna um token vazado identificável num log ou print.
    expect(token).toMatch(/^pdr_[0-9a-f]{64}$/);
  });

  it("dois tokens seguidos nunca são iguais", () => {
    const tokens = new Set(
      Array.from({ length: 50 }, () => gerarTokenDeEntrada())
    );

    expect(tokens.size).toBe(50);
  });

  it("token vazio NÃO vai ao banco", async () => {
    /*
     * O guard é de segurança, não de desempenho: um `WHERE inboundToken = ''`
     * casaria com qualquer linha cuja coluna estivesse em branco, e quem
     * chamasse sem token nenhum escreveria no estoque de uma empresa
     * aleatória. Mesma armadilha já documentada no `tokenAuth`.
     */
    for (const vazio of ["", "   ", null as any, undefined as any]) {
      expect(await buscarPorTokenDeEntrada(vazio)).toBeNull();
    }

    expect(mock(StockIntegration.findOne)).not.toHaveBeenCalled();
  });

  it("procura só entre as integrações de envio, e com o token aparado", async () => {
    await buscarPorTokenDeEntrada("  pdr_abc  ");

    expect(mock(StockIntegration.findOne)).toHaveBeenCalledWith({
      // O `provider` no WHERE impede que um token do Minha Loja Conectada,
      // caso um dia caia nesta coluna, abra a porta de escrita.
      where: { inboundToken: "pdr_abc", provider: PROVIDER_PEDRINHO }
    });
  });
});
