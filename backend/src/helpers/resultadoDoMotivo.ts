/**
 * O que um motivo de finalização SIGNIFICA para o negócio.
 *
 * A lista de motivos é livre por empresa — "Aparelho retirado" numa
 * assistência, "Comprou" numa operação de vendas — e o CRM não tem como
 * adivinhar qual deles quer dizer que o lead virou cliente. Sem essa marcação
 * dá para mostrar a repartição ("108 fecharam por Cliente não respondeu"), mas
 * não existe TAXA de fechamento: ninguém sabe o que dividir por quê.
 *
 * Lista fechada, mesma régua de `plataformasDeOrigem` e dos status de O.S.: o
 * valor entra em SQL cru no relatório, e a lista de permitidos é a proteção.
 *
 * O rótulo em português mora no frontend, como já acontece com a plataforma.
 */
export const RESULTADOS_DO_MOTIVO = ["ganho", "perda", "neutro"] as const;

export type ResultadoDoMotivo = typeof RESULTADOS_DO_MOTIVO[number];

/**
 * **O padrão é `neutro`, e isso não é indecisão.**
 *
 * Os 29 motivos que já existem na base foram cadastrados antes desta coluna.
 * Chutar `perda` neles faria a taxa nascer em 0% em toda empresa — um número
 * errado com cara de medição —, e chutar `ganho` faria o oposto. Neutro é a
 * única resposta honesta para "ninguém classificou ainda", e é ela que faz a
 * tela pedir a classificação em vez de exibir um percentual inventado.
 */
export const RESULTADO_PADRAO: ResultadoDoMotivo = "neutro";

export const ehResultadoValido = (valor?: string | null): boolean =>
  RESULTADOS_DO_MOTIVO.includes(String(valor) as ResultadoDoMotivo);

/**
 * Normaliza o que veio da API. Valor fora da lista vira o padrão em vez de
 * gravar lixo: a coluna alimenta o denominador de uma taxa, e uma string
 * desconhecida ali não somaria em lado nenhum — o atendimento sumiria da conta
 * sem aparecer em lugar nenhum como excluído.
 */
export const normalizarResultado = (valor?: string | null): ResultadoDoMotivo =>
  ehResultadoValido(valor)
    ? (String(valor) as ResultadoDoMotivo)
    : RESULTADO_PADRAO;

/**
 * A taxa de fechamento: dos atendimentos CLASSIFICADOS, quantos foram ganho.
 *
 * **O denominador exclui o `neutro` de propósito**, e é essa a razão de existir
 * um terceiro valor em vez de só ganho/perda. "Pós-venda / Garantia" e
 * "Contato duplicado" não são oportunidades de venda que se perderam — são
 * atendimentos que nunca foram lead. Contá-los como perda afundaria a taxa de
 * uma campanha que está indo bem, e o lojista cortaria verba do anúncio errado,
 * que é exatamente a decisão que este número existe para informar.
 *
 * Devolve `null`, nunca `0`, quando não há nada classificado: "nenhum ganho em
 * zero oportunidades" e "nenhum ganho em 200" são coisas diferentes, e o zero
 * afirmaria um fracasso que não aconteceu. Mesma régua dos tempos de resposta,
 * onde `Number(null)` viraria um 0 que se lê como medição.
 */
export const taxaDeFechamento = (
  ganhos: number,
  classificados: number
): number | null => {
  if (!classificados) return null;
  return Math.round((ganhos / classificados) * 1000) / 10;
};
