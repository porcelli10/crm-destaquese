jest.mock("../../../models/Product", () => ({
  __esModule: true,
  default: { findAll: jest.fn(), count: jest.fn() }
}));
jest.mock("../ConsultarOutrasUnidadesService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../StockIntegrationService", () => ({
  __esModule: true,
  buscarIntegracao: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import { Op } from "sequelize";

import Product from "../../../models/Product";
import ConsultarOutrasUnidadesService from "../ConsultarOutrasUnidadesService";
import PreencherOutrasUnidadesService, {
  PAUSA_ENTRE_CHAMADAS,
  progressoDasOutrasUnidades
} from "../PreencherOutrasUnidadesService";
import { buscarIntegracao } from "../StockIntegrationService";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 18;

/** Sem pausa nos testes; o job usa o padrão. */
const rodar = (extra: any = {}) =>
  PreencherOutrasUnidadesService({ companyId: EMPRESA, pausaMs: 0, ...extra });

const produtos = (quantos: number) =>
  Array.from({ length: quantos }, (_, i) => ({ id: i + 1, sku: `P${i}` }));

beforeEach(() => {
  jest.clearAllMocks();
  mock(buscarIntegracao).mockResolvedValue({ active: true, token: "abc" });
  mock(Product.findAll).mockResolvedValue(produtos(3));
  mock(ConsultarOutrasUnidadesService).mockResolvedValue({ consultado: true });
});

describe("PreencherOutrasUnidadesService", () => {
  it("consulta cada produto da fila", async () => {
    const r = await rodar();

    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledTimes(3);
    expect(r.consultados).toBe(3);
  });

  it("a pausa padrão respeita o teto de 60 chamadas por minuto", async () => {
    // 1200ms => 50/min, com 10 de folga para a sincronização do saldo local,
    // que usa o MESMO token.
    expect(PAUSA_ENTRE_CHAMADAS).toBeGreaterThanOrEqual(1000);
    expect(60000 / PAUSA_ENTRE_CHAMADAS).toBeLessThanOrEqual(60);
  });

  it("força a consulta: o cache de 120s pularia o que a própria fila enfileirou", async () => {
    await rodar();

    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledWith(
      expect.objectContaining({ forcar: true })
    );
  });

  it("os nunca consultados vêm primeiro", async () => {
    /*
     * `NULLS FIRST` é o que faz uma rodada interrompida continuar de onde
     * parou, sem guardar posição em lugar nenhum — e é o que a tela precisa,
     * porque produto sem data é o que aparece vazio.
     */
    await rodar();

    const ordem = mock(Product.findAll).mock.calls[0][0].order;
    expect(String(ordem.val)).toContain("NULLS FIRST");
  });

  it("só pega peça ativa e com código", async () => {
    await rodar();

    const where = mock(Product.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(EMPRESA);
    expect(where.active).toBe(true);
    expect(where.type[Op.ne]).toBe("servico");
  });

  it("desiste depois de 5 falhas seguidas", async () => {
    /*
     * Falha isolada é peça que não existe lá. Cinco em sequência é cota
     * estourada ou token revogado, e insistir 5.000 vezes só enche o log.
     */
    mock(Product.findAll).mockResolvedValue(produtos(50));
    mock(ConsultarOutrasUnidadesService).mockResolvedValue({
      consultado: false,
      motivo: "falhou"
    });

    const r = await rodar();

    expect(r.desistiu).toBe(true);
    expect(r.falhas).toBe(5);
    expect(mock(ConsultarOutrasUnidadesService)).toHaveBeenCalledTimes(5);
  });

  it("falha isolada não interrompe a rodada", async () => {
    mock(Product.findAll).mockResolvedValue(produtos(4));
    mock(ConsultarOutrasUnidadesService)
      .mockResolvedValueOnce({ consultado: false, motivo: "falhou" })
      .mockResolvedValue({ consultado: true });

    const r = await rodar();

    expect(r.desistiu).toBe(false);
    expect(r.falhas).toBe(1);
    expect(r.consultados).toBe(3);
  });

  it("produto que não existe lá conta como pulado, não como falha", async () => {
    // Pulado não zera a paciência: senão um trecho do catálogo que não existe
    // no outro sistema derrubaria a rodada inteira.
    mock(Product.findAll).mockResolvedValue(produtos(6));
    mock(ConsultarOutrasUnidadesService).mockResolvedValue({
      consultado: false,
      motivo: "nao_encontrado"
    });

    const r = await rodar();

    expect(r.pulados).toBe(6);
    expect(r.desistiu).toBe(false);
  });

  it("sem integração ativa, não chama nada", async () => {
    mock(buscarIntegracao).mockResolvedValue(null);

    const r = await rodar();

    expect(mock(Product.findAll)).not.toHaveBeenCalled();
    expect(r.consultados).toBe(0);
  });

  it("integração desligada também não roda", async () => {
    mock(buscarIntegracao).mockResolvedValue({ active: false, token: "abc" });

    await rodar();

    expect(mock(Product.findAll)).not.toHaveBeenCalled();
  });

  it("duas rodadas ao mesmo tempo na mesma empresa: a segunda desiste", async () => {
    /*
     * Duas em paralelo dobrariam o ritmo e estourariam justamente o teto que a
     * pausa existe para respeitar — e o segundo clique no botão é o jeito mais
     * fácil de isso acontecer.
     */
    mock(Product.findAll).mockResolvedValue(produtos(3));

    let segunda: any;
    mock(ConsultarOutrasUnidadesService).mockImplementation(async () => {
      segunda = segunda ?? (await rodar());
      return { consultado: true };
    });

    await rodar();

    expect(segunda.consultados).toBe(0);
  });

  it("libera a empresa mesmo se a rodada estourar", async () => {
    // Sem o `finally`, uma exceção deixaria a empresa travada e o botão nunca
    // voltaria a funcionar.
    mock(Product.findAll).mockRejectedValue(new Error("banco fora"));

    await expect(rodar()).rejects.toThrow("banco fora");

    mock(Product.findAll).mockResolvedValue(produtos(1));
    const r = await rodar();
    expect(r.consultados).toBe(1);
  });
});

describe("progressoDasOutrasUnidades", () => {
  it("conta o total e quantos já têm data", async () => {
    mock(Product.count)
      .mockResolvedValueOnce(5062)
      .mockResolvedValueOnce(1203);

    const p = await progressoDasOutrasUnidades(EMPRESA);

    expect(p).toEqual({
      total: 5062,
      preenchidos: 1203,
      emAndamento: false
    });
  });

  it("os preenchidos são os que têm `stockOtherUnitsAt`", async () => {
    // A data é o que separa "consultado e não tem" de "nunca perguntamos" —
    // por isso o progresso conta a data, e não a quantidade.
    mock(Product.count).mockResolvedValue(0);

    await progressoDasOutrasUnidades(EMPRESA);

    const where = mock(Product.count).mock.calls[1][0].where;
    expect(where.stockOtherUnitsAt[Op.ne]).toBeNull();
  });
});
