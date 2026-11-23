import { cardFicaEmFechado, escolherColunaDeServicoFinalizado } from "../colunaDeServicoFinalizado";

const c = (id: number, name: string, papel: string | null = null) => ({ id, name, papel });

describe("escolherColunaDeServicoFinalizado", () => {
  it("acha o nome do modelo, sem ligar para acento e maiúscula", () => {
    expect(escolherColunaDeServicoFinalizado([c(1, "Agendado"), c(2, " SERVICO  Finalizado ")])?.id).toBe(2);
  });

  it("o nome exato vence o parecido (Rei do Celular)", () => {
    expect(
      escolherColunaDeServicoFinalizado([c(1, "Finalizado Presencial"), c(2, "Serviço finalizado")])?.id
    ).toBe(2);
  });

  it("um parecido só, vale", () => {
    expect(escolherColunaDeServicoFinalizado([c(68, "5 - FINALIZADO", "closed")])?.id).toBe(68);
  });

  it("dois parecidos é ambíguo (uma por unidade)", () => {
    expect(
      escolherColunaDeServicoFinalizado([
        c(1, "Seviço Finalizado - Lajedo"),
        c(2, "Serviço finalizado - Jucati")
      ])
    ).toBeNull();
  });

  it("perdido e compra finalizada ficam de fora", () => {
    expect(escolherColunaDeServicoFinalizado([c(1, "Serviço finalizado", "lost")])).toBeNull();
    expect(escolherColunaDeServicoFinalizado([c(2, "Compra Finalizada")])).toBeNull();
  });

  it("sem a coluna, nada", () => {
    expect(escolherColunaDeServicoFinalizado([c(1, "Fechado")])).toBeNull();
    expect(escolherColunaDeServicoFinalizado([])).toBeNull();
  });
});

describe("cardFicaEmFechado", () => {
  it("Fechado segura; Fechado sem venda e a própria Serviço finalizado não", () => {
    expect(cardFicaEmFechado({ id: 5, name: "Fechado" }, null, 9)).toBe(true);
    expect(cardFicaEmFechado({ id: 5, name: "Fechado sem venda" }, null, 9)).toBe(false);
    expect(cardFicaEmFechado({ id: 9, name: "Serviço finalizado" }, 9, 9)).toBe(false);
    expect(cardFicaEmFechado(null, null, 9)).toBe(false);
  });
});
