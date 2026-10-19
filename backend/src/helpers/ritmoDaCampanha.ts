/**
 * Em que instante cada contato de uma campanha recebe a mensagem.
 *
 * ## Por que existe (2026-10-19)
 *
 * O `calculateDelay` antigo dava o MESMO atraso a todos os contatos:
 * `scheduledAt + messageInterval`, com o intervalo somado uma vez e em
 * milissegundos (20 ms no lugar de 20 s). O "intervalo maior depois de N"
 * comparava a posição com `longerIntervalAfter * 1000` e nunca disparava.
 * Resultado medido no disparo do Clube do Bronze em 16/10: os 10.780 jobs
 * ficaram prontos no mesmo instante, a fila inteira "quente" de uma vez, e o
 * backend travou e entrou em loop de reinício.
 *
 * Aqui a posição na fila MANDA: o contato `i` sai `i` intervalos depois do
 * início, e a cada `longerIntervalAfter` contatos entra uma pausa maior.
 *
 * As três configurações vêm da tela de Campanhas › Configurações, em
 * SEGUNDOS (`messageInterval`, `greaterInterval`) e em QUANTIDADE de
 * mensagens (`longerIntervalAfter` — a tela escreve "segundos" ao lado, mas
 * o significado sempre foi "a cada N mensagens").
 */

export interface RitmoDaCampanha {
  /** segundos entre uma mensagem e a seguinte */
  messageInterval: number;
  /** a cada quantas mensagens entra a pausa maior (0 = nunca) */
  longerIntervalAfter: number;
  /** duração da pausa maior, em segundos (0 = nenhuma) */
  greaterInterval: number;
}

/**
 * Espaçamento mínimo entre duas mensagens, mesmo com "sem intervalo".
 *
 * Sem piso, "sem intervalo" voltaria a pôr milhares de jobs prontos no mesmo
 * milissegundo — o defeito que este arquivo existe para impedir — e a Meta
 * receberia tudo de uma vez (a Coexistência aceita 20 mensagens/s).
 */
export const ESPACAMENTO_MINIMO_MS = 250;

const naoNegativo = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Milissegundos depois do início em que o contato da posição `indice` sai. */
export const deslocamentoDoContato = (
  indice: number,
  ritmo: RitmoDaCampanha
): number => {
  const i = Math.max(0, Math.floor(Number(indice) || 0));
  const passo = Math.max(
    naoNegativo(ritmo.messageInterval) * 1000,
    ESPACAMENTO_MINIMO_MS
  );

  const aCada = Math.floor(naoNegativo(ritmo.longerIntervalAfter));
  const pausa = naoNegativo(ritmo.greaterInterval) * 1000;
  const pausas = aCada > 0 && pausa > 0 ? Math.floor(i / aCada) : 0;

  return i * passo + pausas * pausa;
};

/**
 * O instante de partida da campanha: a hora agendada, ou AGORA se ela já
 * passou (campanha reiniciada, ou agendada para um minuto que já foi).
 *
 * É calculado UMA vez, no começo do processamento. Recalcular a cada lote
 * deslocaria os lotes seguintes pelo tempo gasto enfileirando os anteriores.
 */
export const inicioDaCampanha = (scheduledAt: any, agora: number): number => {
  const agendada = scheduledAt ? new Date(scheduledAt).getTime() : NaN;
  return Number.isFinite(agendada) && agendada > agora ? agendada : agora;
};

/** O `delay` (ms, nunca negativo) do job do contato daquela posição. */
export const atrasoDoContato = (
  indice: number,
  inicio: number,
  agora: number,
  ritmo: RitmoDaCampanha
): number =>
  Math.max(0, inicio + deslocamentoDoContato(indice, ritmo) - agora);
