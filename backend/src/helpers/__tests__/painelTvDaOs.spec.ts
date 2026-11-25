import {
  diaDaPrevisao,
  diasAtePrevisao,
  destaqueDaOs,
  marcasDaOs,
  ordenarParaTv,
  resumoParaTv
} from "../painelTvDaOs";

// 25/11/2026 às 23:30 no Brasil = 26/11 02:30 UTC. É a hora em que comparar
// pelo relógio do processo erra o dia — a 12:00 o teste passaria errado.
const AGORA = Date.parse("2026-11-26T02:30:00Z");

describe("painelTvDaOs", () => {
  it("lê o dia da previsão gravada como meia-noite UTC", () => {
    expect(diaDaPrevisao(new Date("2026-11-25T00:00:00Z"))).toBe("2026-11-25");
    expect(diaDaPrevisao("2026-11-25")).toBe("2026-11-25");
    expect(diaDaPrevisao(null)).toBeNull();
    expect(diaDaPrevisao("lixo")).toBeNull();
  });

  it("conta os dias pelo dia civil do Brasil, não pelo UTC", () => {
    // No UTC já é dia 26; no Brasil ainda é 25: a previsão de 25 vence HOJE.
    expect(diasAtePrevisao(new Date("2026-11-25T00:00:00Z"), AGORA)).toBe(0);
    expect(diasAtePrevisao("2026-11-24", AGORA)).toBe(-1);
    expect(diasAtePrevisao("2026-11-26", AGORA)).toBe(1);
    expect(diasAtePrevisao(null, AGORA)).toBeNull();
  });

  it("vencido vence urgente, que vence prazo próximo, que vence peça", () => {
    expect(
      marcasDaOs({ urgent: true, needsPart: true, deliveryForecast: "2026-11-20" }, AGORA)
    ).toEqual(["vencido", "urgente", "aguardando_peca"]);
    expect(destaqueDaOs({ urgent: true, deliveryForecast: "2026-11-25" }, AGORA)).toBe(
      "urgente"
    );
    expect(destaqueDaOs({ deliveryForecast: "2026-11-26" }, AGORA)).toBe("prazo_proximo");
    expect(destaqueDaOs({ deliveryForecast: "2026-11-27" }, AGORA)).toBe("normal");
    expect(destaqueDaOs({ needsPart: true }, AGORA)).toBe("aguardando_peca");
    expect(destaqueDaOs({}, AGORA)).toBe("normal");
  });

  it("ordena por destaque, depois prazo (sem prazo no fim), depois número", () => {
    const ordens = [
      { number: 1 },
      { number: 2, needsPart: true },
      { number: 3, deliveryForecast: "2026-11-30" },
      { number: 4, deliveryForecast: "2026-11-10" },
      { number: 5, urgent: true },
      { number: 6, deliveryForecast: "2026-11-20" },
      { number: 7, deliveryForecast: "2026-11-25" }
    ];
    expect(ordenarParaTv(ordens, AGORA).map(o => o.number)).toEqual([4, 6, 5, 7, 2, 3, 1]);
  });

  it("o resumo conta a O.S. em cada marca que ela tem", () => {
    expect(
      resumoParaTv(
        [
          { urgent: true, deliveryForecast: "2026-11-01" },
          { needsPart: true },
          { deliveryForecast: "2026-11-25" },
          {}
        ],
        AGORA
      )
    ).toEqual({ total: 4, vencido: 1, urgente: 1, prazo_proximo: 1, aguardando_peca: 1 });
  });
});
