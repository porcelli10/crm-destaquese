/**
 * O sorteio da roleta premiada.
 *
 * Puro de propósito — sem banco, sem rede, sem `Math.random` cravado. É a
 * única parte desta funcionalidade que decide quem ganha o quê, e por isso é a
 * única que precisa ser provável em teste.
 *
 * ## O sorteio acontece no SERVIDOR, sempre
 *
 * A tentação é deixar a página sortear e só avisar o resultado: a animação
 * fica mais simples de escrever. Mas a página é pública e o código dela está à
 * vista de qualquer visitante — quem abrisse o DevTools escolheria o próprio
 * prêmio. Aqui o servidor sorteia, grava, e devolve à página apenas o ÍNDICE
 * da fatia para a roda parar no lugar certo.
 */

export interface FatiaSorteavel {
  id: number;
  weight: number;
  active: boolean;
  isLose: boolean;
  stock: number | null;
  stockUsed: number;
}

/**
 * A fatia ainda pode sair?
 *
 * `stock` nulo é ILIMITADO, e é diferente de zero, que é "acabou". Sem essa
 * distinção uma fatia recém-criada nasceria esgotada.
 */
export const fatiaDisponivel = (fatia: FatiaSorteavel): boolean => {
  if (!fatia.active) return false;
  if (fatia.stock === null || fatia.stock === undefined) return true;
  return fatia.stockUsed < fatia.stock;
};

/**
 * Sorteia uma fatia, com peso.
 *
 * `aleatorio` é injetável só para o teste: com `Math.random` cravado não há
 * como afirmar que peso 9 contra 1 sai nove vezes mais — e essa é justamente a
 * afirmação que separa uma roleta de uma promessa de prejuízo.
 *
 * Regras, e nenhuma delas é preferência:
 *
 * 1. **Peso zero nunca sai.** É o jeito de acabar com um brinde sem tirá-lo do
 *    desenho do cartaz no meio da campanha.
 * 2. **Fatia esgotada nunca sai**, mas continua desenhada: sumir com ela faria
 *    a roda mudar de forma entre um cliente e o outro, na frente da fila.
 * 3. **Sem nenhum prêmio disponível, cai na fatia de derrota.** É o estado
 *    normal do fim de uma campanha — todos os brindes acabaram e a roleta ainda
 *    está no balcão. Devolver "nada" faria a página quebrar em vez de dizer
 *    "não foi dessa vez".
 * 4. **Sem fatia de derrota e sem prêmio, devolve `null`.** Quem chama recusa o
 *    giro com uma frase honesta; inventar um prêmio aqui criaria uma dívida com
 *    o cliente que a loja não tem como pagar.
 */
export const sortearFatia = <T extends FatiaSorteavel>(
  fatias: T[],
  aleatorio: () => number = Math.random
): T | null => {
  const derrota = fatias.find(f => f.isLose && f.active) || null;

  const concorrentes = fatias.filter(
    f => !f.isLose && f.weight > 0 && fatiaDisponivel(f)
  );

  if (concorrentes.length === 0) return derrota;

  const total = concorrentes.reduce((soma, f) => soma + f.weight, 0);

  /*
   * `aleatorio()` devolve [0, 1). Multiplicado pelo total e percorrido
   * acumulando, cada fatia fica com uma faixa proporcional ao peso dela.
   *
   * O `<` e não `<=` importa: com `<=`, o sorteio exatamente na fronteira
   * cairia na fatia ERRADA, e o caso de borda mais provável de aparecer é o
   * `0`, que tem de ser sempre a primeira fatia.
   */
  const alvo = aleatorio() * total;

  let acumulado = 0;
  for (const fatia of concorrentes) {
    acumulado += fatia.weight;
    if (alvo < acumulado) return fatia;
  }

  /*
   * Só se chega aqui por imprecisão de ponto flutuante quando `aleatorio()`
   * devolve algo coladíssimo em 1. A última concorrente é a resposta certa —
   * devolver `null` transformaria um arredondamento em "giro recusado".
   */
  return concorrentes[concorrentes.length - 1];
};

/**
 * As fatias que a roda DESENHA, na ordem em que aparecem.
 *
 * Existe porque o índice devolvido pelo giro é o índice DESTA lista, e é ele
 * que faz a roda parar no lugar certo. Com duas listas — uma para desenhar e
 * outra para sortear — a animação apontaria para um prêmio e o cupom diria
 * outro, sem erro em lugar nenhum e sem ninguém conseguir reproduzir.
 *
 * **Fatia desativada some; fatia esgotada fica.** São coisas diferentes:
 * desativar é o lojista tirando do cartaz, esgotar é o brinde acabando no meio
 * do dia — e a roda mudando de forma entre um cliente e o outro, na frente da
 * fila, lê como defeito.
 */
export const fatiasVisiveis = <T extends FatiaSorteavel & { position: number }>(
  fatias: T[]
): T[] =>
  [...(fatias || [])]
    .filter(f => f.active)
    .sort((a, b) => a.position - b.position || a.id - b.id);
