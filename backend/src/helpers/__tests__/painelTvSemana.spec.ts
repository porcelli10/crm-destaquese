import {
  alertasDaTv,
  diasCivisDesde,
  diasDaSemanaNaTv,
  diasUteisDesde,
  montarSemana,
  rotuloDoDia
} from "../painelTvSemana";

// Quarta 02/12/2026 às 23:30 no Brasil = quinta 03/12 02:30 UTC. É a hora em
// que contar pelo relógio do processo erra o dia (e o dia da semana).
const QUA_NOITE = Date.parse("2026-12-03T02:30:00Z");
// Sábado 28/11/2026, 10:00 no Brasil.
const SABADO = Date.parse("2026-11-28T13:00:00Z");
// Segunda 30/11/2026, 10:00 no Brasil.
const SEGUNDA = Date.parse("2026-11-30T13:00:00Z");

describe("painelTvSemana — a semana", () => {
  it("rótulo curto com dia da semana e data", () => {
    expect(rotuloDoDia("2026-12-07")).toBe("Seg 07/12");
    expect(rotuloDoDia("2026-12-04")).toBe("Sex 04/12");
  });

  it("começa hoje (dia útil civil do Brasil) e pula o fim de semana", () => {
    // No UTC já é quinta; no Brasil ainda é quarta.
    expect(diasDaSemanaNaTv(QUA_NOITE)).toEqual([
      "2026-12-02",
      "2026-12-03",
      "2026-12-04",
      "2026-12-07",
      "2026-12-08"
    ]);
  });

  it("no sábado começa na segunda", () => {
    expect(diasDaSemanaNaTv(SABADO)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
      "2026-12-03",
      "2026-12-04"
    ]);
  });

  it("distribui por prazo; vencidas em Atrasadas; fim de semana cai no próximo dia útil", () => {
    const cartoes = [
      { numero: 1, prazo: "2026-12-02" }, // hoje (quarta)
      { numero: 2, prazo: "2026-12-01" }, // ontem → atrasada
      { numero: 3, prazo: "2026-12-05" }, // sábado → segunda 07
      { numero: 4, prazo: "2026-12-08" }, // último dia
      { numero: 5, prazo: "2026-12-09" }, // depois da janela → fora
      { numero: 6, prazo: null }, // sem prazo → fora
      { numero: 7, prazo: "2026-11-20" } // atrasada mais antiga
    ];
    const { semana, atrasadas } = montarSemana(cartoes, QUA_NOITE);
    expect(semana.map(d => d.rotulo)).toEqual([
      "Qua 02/12",
      "Qui 03/12",
      "Sex 04/12",
      "Seg 07/12",
      "Ter 08/12"
    ]);
    expect(semana.map(d => d.ordens.map(o => o.numero))).toEqual([[1], [], [], [3], [4]]);
    expect(atrasadas.map(o => o.numero)).toEqual([7, 2]);
  });

  it("no sábado, prazo de hoje vai para a segunda, não para Atrasadas", () => {
    const { semana, atrasadas } = montarSemana(
      [{ prazo: "2026-11-28" }, { prazo: "2026-11-27" }],
      SABADO
    );
    expect(semana[0].dia).toBe("2026-11-30");
    expect(semana[0].ordens).toHaveLength(1);
    expect(atrasadas).toHaveLength(1);
  });
});

describe("painelTvSemana — contagem de dias", () => {
  it("dias úteis não contam o fim de semana nem o dia da abertura", () => {
    // Aberta sexta 27/11: na segunda 30 conta 1.
    expect(diasUteisDesde("2026-11-27T15:00:00Z", SEGUNDA)).toBe(1);
    // Aberta quinta 26/11: sex + seg = 2.
    expect(diasUteisDesde("2026-11-26T15:00:00Z", SEGUNDA)).toBe(2);
    // Aberta hoje: 0.
    expect(diasUteisDesde("2026-11-30T11:00:00Z", SEGUNDA)).toBe(0);
    expect(diasUteisDesde(null, SEGUNDA)).toBeNull();
  });

  it("a abertura às 22h no Brasil é daquele dia, não do seguinte (UTC)", () => {
    // Sexta 27/11 22:00 no Brasil = sábado 28 01:00 UTC.
    expect(diasUteisDesde("2026-11-28T01:00:00Z", SEGUNDA)).toBe(1);
    expect(diasCivisDesde("2026-11-28T01:00:00Z", SEGUNDA)).toBe(3);
  });
});

describe("painelTvSemana — alertas", () => {
  const base = { equipamento: "Câmera · Canon · R6" };

  it("orçamento atrasado: aberta/avaliação há mais de 2 dias úteis", () => {
    const a = alertasDaTv(
      [
        { ...base, numero: 1, status: "aberto", abertaEm: "2026-11-25T15:00:00Z" }, // qua → 3 úteis
        { ...base, numero: 2, status: "avaliacao", abertaEm: "2026-11-26T15:00:00Z" }, // 2 úteis
        { ...base, numero: 3, status: "aprovado", abertaEm: "2026-11-01T15:00:00Z" }
      ],
      [],
      null,
      SEGUNDA
    );
    expect(a.orcamentoAtrasado).toEqual({
      total: 1,
      itens: [{ numero: 1, equipamento: base.equipamento, dias: 3 }]
    });
  });

  it("aguardando aprovação: dias corridos desde a entrada no orçamento, mais antigo primeiro", () => {
    const a = alertasDaTv(
      [
        { ...base, numero: 1, status: "orcamento", entradaNoOrcamento: "2026-11-21T15:00:00Z" },
        { ...base, numero: 2, status: "orcamento", entradaNoOrcamento: "2026-11-10T15:00:00Z" }
      ],
      [],
      null,
      SEGUNDA
    );
    expect(a.aguardandoAprovacao.itens.map(i => [i.numero, i.dias])).toEqual([
      [2, 20],
      [1, 9]
    ]);
  });

  it("entregas de hoje e amanhã, hoje primeiro", () => {
    const a = alertasDaTv(
      [
        { ...base, numero: 1, status: "aprovado", deliveryForecast: "2026-12-01" },
        { ...base, numero: 2, status: "aprovado", deliveryForecast: "2026-11-30" },
        { ...base, numero: 3, status: "aprovado", deliveryForecast: "2026-12-02" },
        { ...base, numero: 4, status: "aprovado", deliveryForecast: "2026-11-29" }
      ],
      [],
      null,
      SEGUNDA
    );
    expect(a.entregasHojeAmanha.itens.map(i => [i.numero, i.dias])).toEqual([
      [2, 0],
      [1, 1]
    ]);
  });

  it("prontas sem retirada: só depois da régua; retirada/abandonada fora; perto dos 90", () => {
    const concluidas = [
      { ...base, numero: 1, status: "concluido", closedAt: "2026-11-20T15:00:00Z" },
      { ...base, numero: 2, status: "concluido", closedAt: "2026-09-10T15:00:00Z" }, // 81 dias
      { ...base, numero: 3, status: "concluido", closedAt: "2026-11-20T15:00:00Z", retiradoEm: "2026-11-21T15:00:00Z" },
      { ...base, numero: 4, status: "concluido", closedAt: "2026-11-20T15:00:00Z", abandonadoEm: "2026-11-25T15:00:00Z" },
      { ...base, numero: 5, status: "concluido", closedAt: "2026-08-01T15:00:00Z" } // antes da régua
    ];
    const a = alertasDaTv([], concluidas, "2026-09-01T00:00:00Z", SEGUNDA);
    expect(a.prontasSemRetirada.itens.map(i => [i.numero, i.dias])).toEqual([
      [2, 81],
      [1, 10]
    ]);
    expect(a.perto90.itens.map(i => i.numero)).toEqual([2]);

    // Régua nunca ligada: o passivo concluído não tem como saber de retirada.
    const sem = alertasDaTv([], concluidas, null, SEGUNDA);
    expect(sem.prontasSemRetirada).toEqual({ total: 0, itens: [] });
    expect(sem.perto90.total).toBe(0);
  });

  it("a contagem é o total; os itens param em 8", () => {
    const muitas = Array.from({ length: 12 }, (_, i) => ({
      ...base,
      numero: i + 1,
      status: "orcamento",
      entradaNoOrcamento: "2026-11-20T15:00:00Z"
    }));
    const a = alertasDaTv(muitas, [], null, SEGUNDA);
    expect(a.aguardandoAprovacao.total).toBe(12);
    expect(a.aguardandoAprovacao.itens).toHaveLength(8);
  });
});
