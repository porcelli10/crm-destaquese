/*
 * A regra do rateio por percentual.
 *
 * O que estes testes protegem é a PROPORÇÃO A CADA PASSO, e não só no fim. É a
 * diferença entre esta implementação e o sorteio aleatório que ela substitui:
 * com 12 a 66 leads por dia (medido na produção em 2026-09-03), uma régua que
 * só converge "no longo prazo" é uma régua que o lojista vê errada todo dia.
 */
import {
  MAXIMO_DE_ALVOS,
  PESO_MAXIMO,
  PESO_MINIMO,
  composicaoMudou,
  escolherProximo,
  percentuaisDoRateio
} from "../distribuicaoPorPeso";

/** Roda a régua N vezes, atualizando os contadores como o banco faria. */
const rodar = (
  alvos: { userId: number; weight: number }[],
  vezes: number
): Record<number, number> => {
  const estado = alvos.map(a => ({ ...a, assignedCount: 0 }));
  const saida: Record<number, number> = {};

  for (let i = 0; i < vezes; i += 1) {
    const escolhido = escolherProximo(estado);
    if (escolhido === null) break;
    const linha = estado.find(e => e.userId === escolhido);
    if (linha) linha.assignedCount += 1;
    saida[escolhido] = (saida[escolhido] || 0) + 1;
  }

  return saida;
};

describe("escolherProximo", () => {
  it("reparte 50/30/20 exatamente, e já nos dez primeiros", () => {
    const alvos = [
      { userId: 1, weight: 50 },
      { userId: 2, weight: 30 },
      { userId: 3, weight: 20 }
    ];

    expect(rodar(alvos, 10)).toEqual({ 1: 5, 2: 3, 3: 2 });
  });

  it("mantém a proporção em QUALQUER prefixo, não só no fim", () => {
    /*
     * É o ponto todo. Um sorteio aleatório acerta 50/30/20 em 10 mil rodadas e
     * entrega 7/2/1 num dia de 10 leads — e é o dia que a equipe vê.
     */
    const alvos = [
      { userId: 1, weight: 50 },
      { userId: 2, weight: 30 },
      { userId: 3, weight: 20 }
    ];

    // Em nenhum ponto alguém fica com mais de um lead à frente da própria cota.
    for (let n = 1; n <= 60; n += 1) {
      const dist = rodar(alvos, n);
      const total = Object.values(dist).reduce((s, v) => s + v, 0);
      expect(total).toBe(n);

      for (const alvo of alvos) {
        const esperado = (n * alvo.weight) / 100;
        const recebido = dist[alvo.userId] || 0;
        expect(Math.abs(recebido - esperado)).toBeLessThan(1);
      }
    }
  });

  it("pesos iguais viram revezamento simples", () => {
    const alvos = [
      { userId: 7, weight: 1 },
      { userId: 8, weight: 1 },
      { userId: 9, weight: 1 }
    ];

    expect(rodar(alvos, 9)).toEqual({ 7: 3, 8: 3, 9: 3 });
  });

  it("uma pessoa só recebe tudo", () => {
    expect(rodar([{ userId: 4, weight: 7 }], 5)).toEqual({ 4: 5 });
  });

  it("dá o primeiro lead a quem tem o MAIOR peso", () => {
    /*
     * Com todo mundo zerado, um empate mal resolvido daria o primeiro ao de
     * menor id — e numa régua 90/10 o primeiro lead do dia iria para quem
     * deveria receber um em dez.
     */
    const escolhido = escolherProximo([
      { userId: 1, weight: 10, assignedCount: 0 },
      { userId: 2, weight: 90, assignedCount: 0 }
    ]);

    expect(escolhido).toBe(2);
  });

  it("empate de custo e de recebidos desempata pelo menor id, e é reproduzível", () => {
    const alvos = [
      { userId: 9, weight: 1, assignedCount: 0 },
      { userId: 3, weight: 1, assignedCount: 0 }
    ];

    expect(escolherProximo(alvos)).toBe(3);
    expect(escolherProximo(alvos)).toBe(3);
  });

  it("quem está atrás da cota recebe, mesmo tendo o menor peso", () => {
    const escolhido = escolherProximo([
      { userId: 1, weight: 50, assignedCount: 5 },
      { userId: 2, weight: 30, assignedCount: 3 },
      { userId: 3, weight: 20, assignedCount: 1 }
    ]);

    // 6/50 = 0,12 · 4/30 = 0,133 · 2/20 = 0,10 → o de peso 20 está mais atrás.
    expect(escolhido).toBe(3);
  });

  it("peso zero ou negativo NÃO recebe nada", () => {
    /*
     * Zero é a mesma coisa que estar de fora, e o interruptor `active` é o
     * caminho certo para isso. O que não pode é receber: o admin que digitou
     * zero está dizendo "esta pessoa não recebe".
     */
    expect(
      escolherProximo([
        { userId: 1, weight: 0, assignedCount: 0 },
        { userId: 2, weight: -3, assignedCount: 0 }
      ])
    ).toBeNull();

    expect(
      escolherProximo([
        { userId: 1, weight: 0, assignedCount: 0 },
        { userId: 2, weight: 5, assignedCount: 900 }
      ])
    ).toBe(2);
  });

  it("lista vazia devolve null, e não um id inventado", () => {
    // Quem chama loga e NÃO distribui. Devolver qualquer coisa aqui atribuiria
    // o atendimento a uma pessoa que ninguém escolheu.
    expect(escolherProximo([])).toBeNull();
    expect(escolherProximo(null as any)).toBeNull();
  });

  it("contador negativo no banco não quebra a conta", () => {
    // Não deveria acontecer, mas um valor estranho na coluna não pode fazer a
    // régua escolher por ordem de leitura do banco.
    expect(
      escolherProximo([
        { userId: 1, weight: 1, assignedCount: -5 },
        { userId: 2, weight: 1, assignedCount: 0 }
      ])
    ).toBe(1);
  });
});

describe("percentuaisDoRateio", () => {
  it("traduz peso em percentual, que é a pergunta que o admin faz", () => {
    expect(
      percentuaisDoRateio([
        { userId: 1, weight: 5, assignedCount: 0 },
        { userId: 2, weight: 3, assignedCount: 0 },
        { userId: 3, weight: 2, assignedCount: 0 }
      ])
    ).toEqual({ 1: 50, 2: 30, 3: 20 });
  });

  it("5/3/2 e 50/30/20 dizem a mesma coisa", () => {
    const a = percentuaisDoRateio([
      { userId: 1, weight: 5, assignedCount: 0 },
      { userId: 2, weight: 5, assignedCount: 0 }
    ]);
    const b = percentuaisDoRateio([
      { userId: 1, weight: 50, assignedCount: 0 },
      { userId: 2, weight: 50, assignedCount: 0 }
    ]);

    expect(a).toEqual(b);
  });

  it("uma casa decimal, e a soma fecha em ~100", () => {
    const p = percentuaisDoRateio([
      { userId: 1, weight: 1, assignedCount: 0 },
      { userId: 2, weight: 1, assignedCount: 0 },
      { userId: 3, weight: 1, assignedCount: 0 }
    ]);

    expect(p).toEqual({ 1: 33.3, 2: 33.3, 3: 33.3 });
  });

  it("peso inválido fica FORA do divisor", () => {
    // Incluí-lo faria a soma dos percentuais MOSTRADOS dar menos de 100% sem a
    // tela explicar por quê.
    expect(
      percentuaisDoRateio([
        { userId: 1, weight: 1, assignedCount: 0 },
        { userId: 2, weight: 1, assignedCount: 0 },
        { userId: 3, weight: 0, assignedCount: 0 }
      ])
    ).toEqual({ 1: 50, 2: 50 });
  });

  it("lista vazia devolve mapa vazio, nunca divisão por zero", () => {
    expect(percentuaisDoRateio([])).toEqual({});
  });
});

describe("composicaoMudou", () => {
  const linha = (userId: number, weight: number, active = true) => ({
    userId,
    weight,
    active
  });

  it("salvar sem mexer em nada NÃO zera os contadores", () => {
    expect(
      composicaoMudou([linha(1, 5), linha(2, 5)], [linha(1, 5), linha(2, 5)])
    ).toBe(false);
  });

  it("a ordem das linhas não conta", () => {
    // A tela pode reordenar sem que isso signifique nada para a régua.
    expect(
      composicaoMudou([linha(1, 5), linha(2, 3)], [linha(2, 3), linha(1, 5)])
    ).toBe(false);
  });

  it("alguém ENTRANDO zera — é o buraco que isto fecha", () => {
    /*
     * Sem zerar, o recém-chegado tem contador 0 contra as centenas dos
     * veteranos e recebe TODOS os leads até alcançá-los: dias de fila desviada
     * para uma pessoa só, que é exatamente como um rateio quebrado se parece.
     */
    expect(
      composicaoMudou([linha(1, 5)], [linha(1, 5), linha(2, 5)])
    ).toBe(true);
  });

  it("alguém SAINDO zera", () => {
    expect(
      composicaoMudou([linha(1, 5), linha(2, 5)], [linha(1, 5)])
    ).toBe(true);
  });

  it("mudar um peso zera", () => {
    expect(composicaoMudou([linha(1, 5)], [linha(1, 7)])).toBe(true);
  });

  it("desativar alguém zera", () => {
    expect(composicaoMudou([linha(1, 5)], [linha(1, 5, false)])).toBe(true);
  });
});

describe("as constantes", () => {
  it("o teto do peso é a escala em que a pessoa já pensa", () => {
    // Cem porque é a mesma escala de uma porcentagem; com 9.997 e 3 a tela
    // mostraria "99,97% / 0,03%", que ninguém consegue calibrar.
    expect(PESO_MINIMO).toBe(1);
    expect(PESO_MAXIMO).toBe(100);
  });

  it("cabe o dobro da maior equipe da base", () => {
    // A maior tem 10 usuários (Ritech, medido em 2026-09-03).
    expect(MAXIMO_DE_ALVOS).toBeGreaterThanOrEqual(20);
  });
});
