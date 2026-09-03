/**
 * A regra do rateio de atendimentos por percentual.
 *
 * Arquivo próprio, sem model nenhum importado, pelo mesmo motivo que já tirou
 * o `numeroBrasileiro` de dentro do `FindContactByNumber`: quem só precisa da
 * REGRA não deveria carregar o Sequelize inteiro — e sem isso ela não é
 * testável fora do contexto do app.
 */

/** Peso mínimo aceito. Zero é a mesma coisa que estar desativado, e a tela tem o interruptor para isso. */
export const PESO_MINIMO = 1;

/*
 * Teto do peso.
 *
 * Não protege contra nada no cálculo (a razão é relativa e 10.000 funcionaria
 * igual). Protege a LEITURA: com 9.997 e 3 a tela mostra "99,97% / 0,03%", que
 * ninguém consegue calibrar. Cem é a escala em que a pessoa já pensa, porque é
 * a mesma de uma porcentagem.
 */
export const PESO_MAXIMO = 100;

/*
 * Quantas pessoas cabem na régua.
 *
 * A maior equipe da base tem 10 usuários (Ritech, medido em 2026-09-03), e a
 * segunda tem 8. Vinte dá folga para o dobro da maior e ainda mantém a tela
 * legível — acima disso o percentual de cada linha vira ruído de uma casa
 * decimal.
 */
export const MAXIMO_DE_ALVOS = 20;

export interface AlvoDoRateio {
  userId: number;
  weight: number;
  /** Quantos este já recebeu desde o último acerto de contas. */
  assignedCount: number;
}

/**
 * Quem recebe o PRÓXIMO atendimento.
 *
 * ## Determinístico, e não sorteado
 *
 * O reflexo é sortear com pesos: gera a proporção certa no infinito. O
 * problema é o curto prazo, e é nele que esta função vive — medido em
 * 2026-09-03, as empresas abrem de 12 a 66 atendimentos novos por dia. Num
 * 50/30/20 aleatório, um dia de 10 leads sai 7/2/1 com frequência alta, e
 * quem está de fora não tem como saber que a régua está correta: parece
 * defeito, e a reclamação é diária.
 *
 * A escolha é a do **menor custo marginal**: entre os candidatos, ganha quem
 * minimiza `(recebidos + 1) / peso`. É o método D'Hondt, o mesmo da
 * distribuição proporcional de cadeiras, e ele mantém a proporção correta *a
 * cada passo* — não só no fim. Com pesos 50/30/20 os dez primeiros saem
 * exatamente 5/3/2, e o mesmo vale para qualquer prefixo.
 *
 * ## Os empates são resolvidos, e por isso o resultado é reproduzível
 *
 * Empate no custo → quem tem menos recebidos; empate de novo → menor `userId`.
 * Sem uma ordem total, duas chamadas com o mesmo estado poderiam devolver
 * pessoas diferentes conforme a ordem em que o banco entregou as linhas, e o
 * teste que prova a sequência não seria escrevível.
 *
 * ## O que NÃO entra
 *
 * Peso zero ou negativo, e linha desativada. Devolver `null` é a resposta
 * honesta de "não há a quem dar" — quem chama loga e não distribui, em vez de
 * atribuir a alguém que ninguém escolheu.
 */
export const escolherProximo = (alvos: AlvoDoRateio[]): number | null => {
  const candidatos = (alvos || []).filter(
    a => a && Number(a.weight) >= PESO_MINIMO
  );

  if (!candidatos.length) return null;

  let escolhido: AlvoDoRateio | null = null;
  let melhorCusto = Number.POSITIVE_INFINITY;

  for (const alvo of candidatos) {
    const recebidos = Math.max(Number(alvo.assignedCount) || 0, 0);
    const custo = (recebidos + 1) / Number(alvo.weight);

    if (
      custo < melhorCusto ||
      (custo === melhorCusto &&
        escolhido !== null &&
        (recebidos < Math.max(Number(escolhido.assignedCount) || 0, 0) ||
          (recebidos === Math.max(Number(escolhido.assignedCount) || 0, 0) &&
            alvo.userId < escolhido.userId)))
    ) {
      melhorCusto = custo;
      escolhido = alvo;
    }
  }

  return escolhido ? escolhido.userId : null;
};

/**
 * O percentual que cada peso representa, para a TELA.
 *
 * Existe porque "peso 5" não responde a pergunta que o admin está fazendo — a
 * pergunta é "de cada dez leads, quantos vão para essa pessoa?". Mesma decisão
 * já tomada na roleta premiada, onde o modal mostra a chance calculada ao lado
 * de cada peso.
 *
 * Devolve um mapa `userId -> percentual`, com uma casa decimal. Linha
 * desativada e peso inválido ficam FORA do divisor: incluí-los faria a soma
 * dos percentuais mostrados dar menos de 100% sem a tela explicar por quê.
 */
export const percentuaisDoRateio = (
  alvos: AlvoDoRateio[]
): Record<number, number> => {
  const candidatos = (alvos || []).filter(
    a => a && Number(a.weight) >= PESO_MINIMO
  );

  const total = candidatos.reduce((soma, a) => soma + Number(a.weight), 0);
  if (!total) return {};

  const saida: Record<number, number> = {};
  for (const alvo of candidatos) {
    saida[alvo.userId] =
      Math.round((Number(alvo.weight) / total) * 1000) / 10;
  }
  return saida;
};

/**
 * A composição mudou entre a régua gravada e a que está sendo salva?
 *
 * É o que decide se os contadores são zerados. Zerar SEMPRE que alguém aperta
 * Salvar puniria quem abriu a tela e saiu sem mudar nada; não zerar nunca abre
 * o buraco oposto e pior: entrando numa régua velha, o recém-chegado tem
 * `assignedCount` zero contra as centenas dos veteranos, e receberia **todos**
 * os leads até alcançá-los — dias inteiros de fila desviada para uma pessoa
 * só, o que se lê exatamente como o rateio quebrado.
 *
 * Compara o conjunto de pessoas, os pesos e o estado ativo. Ordem não conta: a
 * tela pode reordenar as linhas sem que isso signifique nada.
 */
export const composicaoMudou = (
  antes: { userId: number; weight: number; active: boolean }[],
  depois: { userId: number; weight: number; active: boolean }[]
): boolean => {
  const chave = (
    lista: { userId: number; weight: number; active: boolean }[]
  ) =>
    (lista || [])
      .map(l => `${l.userId}:${Number(l.weight)}:${l.active ? 1 : 0}`)
      .sort()
      .join("|");

  return chave(antes) !== chave(depois);
};
