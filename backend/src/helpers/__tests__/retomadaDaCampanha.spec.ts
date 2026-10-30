import { jobAindaVaiRodar, planoDeProcessamento } from "../retomadaDaCampanha";

const T0 = Date.parse("2026-10-29T15:55:00.000Z");
const MIN = 60_000;

describe("plano de processamento da campanha", () => {
  it("primeira rodada: materializa o público e começa da posição zero", () => {
    const plano = planoDeProcessamento({
      enviosJaCriados: 0,
      primeiroEnvioEm: null,
      scheduledAt: new Date(T0),
      agora: T0,
      tamanhoDoLote: 50
    });
    expect(plano).toEqual({ retomada: false, materializar: true, offset: 0, inicio: T0 });
  });

  it("campanha com envio criado é RETOMADA: nunca refaz o público (o caso de 29/10)", () => {
    const plano = planoDeProcessamento({
      enviosJaCriados: 1350,
      primeiroEnvioEm: new Date(T0 + 2_000),
      scheduledAt: new Date(T0),
      agora: T0 + 5 * MIN,
      tamanhoDoLote: 50
    });
    expect(plano.retomada).toBe(true);
    expect(plano.materializar).toBe(false);
  });

  it("o offset volta um lote antes do que já foi preparado, nunca abaixo de zero", () => {
    const base = {
      primeiroEnvioEm: new Date(T0),
      scheduledAt: new Date(T0),
      agora: T0 + MIN,
      tamanhoDoLote: 50
    };
    expect(planoDeProcessamento({ ...base, enviosJaCriados: 1350 }).offset).toBe(1300);
    expect(planoDeProcessamento({ ...base, enviosJaCriados: 30 }).offset).toBe(0);
    expect(planoDeProcessamento({ ...base, enviosJaCriados: 7, tamanhoDoLote: 0 }).offset).toBe(6);
  });

  it("a partida da retomada é a ORIGINAL (o primeiro envio), não o relógio do reinício", () => {
    const primeiro = T0 + 1_500;
    const plano = planoDeProcessamento({
      enviosJaCriados: 1350,
      primeiroEnvioEm: new Date(primeiro).toISOString(),
      scheduledAt: new Date(T0),
      agora: T0 + 5 * MIN,
      tamanhoDoLote: 50
    });
    expect(plano.inicio).toBe(primeiro);
    // Sem isto, `inicioDaCampanha` devolveria "agora" e o ritmo pularia 5 min.
    expect(plano.inicio).toBeLessThan(T0 + 5 * MIN);
  });

  it("primeiro envio ilegível cai na partida normal", () => {
    const plano = planoDeProcessamento({
      enviosJaCriados: 10,
      primeiroEnvioEm: "nao-e-data",
      scheduledAt: new Date(T0),
      agora: T0 + MIN,
      tamanhoDoLote: 50
    });
    expect(plano.inicio).toBe(T0 + MIN);
  });

  it("primeiro envio NUNCA empurra a partida para depois do relógio normal", () => {
    // Relógio do servidor atrasado ou dado estranho: o menor dos dois vale.
    const plano = planoDeProcessamento({
      enviosJaCriados: 10,
      primeiroEnvioEm: new Date(T0 + 10 * MIN),
      scheduledAt: new Date(T0),
      agora: T0 + MIN,
      tamanhoDoLote: 50
    });
    expect(plano.inicio).toBe(T0 + MIN);
  });
});

describe("jobAindaVaiRodar", () => {
  it("delayed, waiting e active ainda vão rodar", () => {
    for (const s of ["delayed", "waiting", "active", "paused"]) {
      expect(jobAindaVaiRodar(s)).toBe(true);
    }
  });

  it("completed, failed, stuck e ausente já não contam", () => {
    for (const s of ["completed", "failed", "stuck", "", null, undefined]) {
      expect(jobAindaVaiRodar(s as any)).toBe(false);
    }
  });
});
