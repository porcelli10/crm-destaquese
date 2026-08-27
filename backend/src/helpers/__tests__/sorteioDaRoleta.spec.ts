import {
  fatiaDisponivel,
  fatiasVisiveis,
  sortearFatia
} from "../sorteioDaRoleta";

const fatia = (over: any = {}) => ({
  id: 1,
  weight: 1,
  active: true,
  isLose: false,
  stock: null as number | null,
  stockUsed: 0,
  position: 0,
  ...over
});

describe("disponibilidade da fatia", () => {
  /*
   * Nulo é ILIMITADO e zero é ACABOU. Sem essa distinção, uma fatia
   * recém-criada nasceria esgotada — e o lojista veria o desconto sumir da
   * roda no primeiro giro.
   */
  it("estoque nulo é ilimitado, e zero é acabou", () => {
    expect(fatiaDisponivel(fatia({ stock: null, stockUsed: 999 }))).toBe(true);
    expect(fatiaDisponivel(fatia({ stock: 0, stockUsed: 0 }))).toBe(false);
  });

  it("acaba quando o usado alcança o total", () => {
    expect(fatiaDisponivel(fatia({ stock: 3, stockUsed: 2 }))).toBe(true);
    expect(fatiaDisponivel(fatia({ stock: 3, stockUsed: 3 }))).toBe(false);
  });

  it("desativada nunca está disponível", () => {
    expect(fatiaDisponivel(fatia({ active: false }))).toBe(false);
  });
});

describe("sorteio ponderado", () => {
  /*
   * O TESTE QUE JUSTIFICA O PESO EXISTIR.
   *
   * Sem ele não há como afirmar que peso 9 contra 1 sai nove vezes mais — e
   * essa é exatamente a afirmação que separa uma roleta de uma promessa de
   * prejuízo. Com `Math.random` cravado no código, esta asserção seria
   * impossível de escrever.
   */
  it("respeita a proporção dos pesos", () => {
    const fatias = [
      fatia({ id: 1, weight: 9 }),
      fatia({ id: 2, weight: 1, position: 1 })
    ];

    const contagem: Record<number, number> = { 1: 0, 2: 0 };
    for (let i = 0; i < 10000; i += 1) {
      const sorteada = sortearFatia(fatias, () => i / 10000);
      contagem[sorteada!.id] += 1;
    }

    expect(contagem[1]).toBe(9000);
    expect(contagem[2]).toBe(1000);
  });

  /*
   * A borda mais provável de acontecer de verdade: `Math.random()` devolve
   * `[0, 1)`, então o zero sai. Com `<=` no lugar de `<`, ele cairia na fatia
   * errada.
   */
  it("o sorteio em 0 é a PRIMEIRA fatia", () => {
    const fatias = [
      fatia({ id: 1, weight: 5 }),
      fatia({ id: 2, weight: 5, position: 1 })
    ];
    expect(sortearFatia(fatias, () => 0)!.id).toBe(1);
  });

  it("peso zero nunca sai", () => {
    const fatias = [
      fatia({ id: 1, weight: 0 }),
      fatia({ id: 2, weight: 1, position: 1 })
    ];

    for (let i = 0; i < 100; i += 1) {
      expect(sortearFatia(fatias, () => i / 100)!.id).toBe(2);
    }
  });

  it("fatia esgotada não sai, mas continua na lista", () => {
    const fatias = [
      fatia({ id: 1, weight: 1, stock: 1, stockUsed: 1 }),
      fatia({ id: 2, weight: 1, position: 1 })
    ];

    for (let i = 0; i < 100; i += 1) {
      expect(sortearFatia(fatias, () => i / 100)!.id).toBe(2);
    }
  });

  /*
   * O estado normal do FIM de uma campanha: todos os brindes acabaram e a
   * roleta ainda está no balcão. Devolver "nada" faria a página quebrar em vez
   * de dizer "não foi dessa vez".
   */
  it("sem nenhum prêmio disponível, cai na fatia de derrota", () => {
    const fatias = [
      fatia({ id: 1, weight: 1, stock: 2, stockUsed: 2 }),
      fatia({ id: 9, isLose: true, weight: 0, position: 1 })
    ];

    expect(sortearFatia(fatias, () => 0.5)!.id).toBe(9);
  });

  /*
   * Sem prêmio E sem derrota, `null` — quem chama recusa o giro com uma frase
   * honesta. Inventar um prêmio aqui criaria uma dívida com o cliente que a
   * loja não tem como pagar.
   */
  it("sem prêmio e sem derrota, devolve null", () => {
    const fatias = [fatia({ id: 1, weight: 1, stock: 0, stockUsed: 0 })];
    expect(sortearFatia(fatias, () => 0.5)).toBeNull();
  });

  /*
   * A fatia de derrota NUNCA concorre com peso: ela é o fundo do poço, não uma
   * opção entre outras. Se concorresse, dar peso a ela seria a única forma de
   * controlar a chance de perder — e esquecer o peso faria todo mundo ganhar.
   */
  it("a derrota não concorre enquanto houver prêmio", () => {
    const fatias = [
      fatia({ id: 1, weight: 1 }),
      fatia({ id: 9, isLose: true, weight: 100, position: 1 })
    ];

    for (let i = 0; i < 100; i += 1) {
      expect(sortearFatia(fatias, () => i / 100)!.id).toBe(1);
    }
  });
});

describe("fatias visíveis", () => {
  /*
   * A MESMA lista alimenta o desenho da roda e o índice em que ela para. Duas
   * ordenações fariam a animação apontar para um prêmio e o cupom dizer outro
   * — sem erro em lugar nenhum e sem ninguém conseguir reproduzir.
   */
  it("ordena por position, desempatando pelo id", () => {
    const fatias = [
      fatia({ id: 3, position: 1 }),
      fatia({ id: 1, position: 0 }),
      fatia({ id: 2, position: 1 })
    ];

    expect(fatiasVisiveis(fatias).map(f => f.id)).toEqual([1, 2, 3]);
  });

  /*
   * Desativada some do desenho; esgotada continua. São coisas diferentes:
   * desativar é o lojista tirando do cartaz, esgotar é o brinde acabando no
   * meio do dia — e a roda mudando de forma na frente da fila lê como defeito.
   */
  it("esconde a desativada e mantém a esgotada", () => {
    const fatias = [
      fatia({ id: 1, active: false }),
      fatia({ id: 2, stock: 1, stockUsed: 1, position: 1 })
    ];

    expect(fatiasVisiveis(fatias).map(f => f.id)).toEqual([2]);
  });
});
