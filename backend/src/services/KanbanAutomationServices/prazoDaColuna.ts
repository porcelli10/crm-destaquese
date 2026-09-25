/**
 * "O card está há tempo demais nesta coluna" — as regras, sem banco e sem
 * relógio de produção.
 *
 * ## O gatilho se chamava "Tempo na Coluna" e media outra coisa
 *
 * Ele existia desde 2026-07-09 e nunca rodou: medido em 2026-09-25, das **106
 * automações ativas 105 são `on_enter`** e uma é `recurring` — **zero** usam
 * `idle_column` ou `no_interaction` —, e a tabela de marcadores
 * (`TicketCustomFields` com `_kbauto_%`) tem **zero linhas**.
 *
 * E o que ele media não era o que o nome diz: o corte era
 * `Ticket.updatedAt` — a INATIVIDADE do atendimento —, que muda a cada
 * mensagem, cada aceite, cada edição. Para **8.833 dos 15.090 cards (59%)** as
 * duas medidas dão respostas diferentes: o card entrou na coluna ontem,
 * recebeu mensagem agora, e por `updatedAt` "não está parado" — embora esteja
 * na etapa há um dia.
 *
 * Quem sabe quando o card entrou na coluna é **`TicketTags.createdAt`**, o
 * mesmo carimbo que a métrica "Espera no Suporte" dos Relatórios já usa.
 *
 * As duas perguntas continuam existindo, e agora cada gatilho faz o que o
 * rótulo promete:
 *
 * | gatilho | mede | serve para |
 * |---|---|---|
 * | `idle_column` ("Tempo na Coluna") | `TicketTags.createdAt` | SLA da etapa |
 * | `no_interaction` ("Sem Interação") | `Ticket.updatedAt` | follow-up de conversa parada |
 */

/** Abaixo disso o job (que passa de 5 em 5 min) não consegue ser pontual. */
export const PRAZO_MINIMO_MIN = 5;

/** Um ano. Acima disso é engano de digitação, não regra. */
export const PRAZO_MAXIMO_MIN = 525600;

/**
 * O prazo em MINUTOS, de onde quer que ele venha.
 *
 * O formato antigo guardava `days` (inteiro), e é o único que a tela sabia
 * escrever. "Card parado 2 horas em Orçamento" — o caso que motivou tudo isto
 * — não cabe em dias, então o formato novo é `minutes`. Os dois são lidos:
 * `minutes` vence, e `days` continua valendo para qualquer automação antiga.
 *
 * Devolve `null` para o que não dá para usar, e quem chama PULA a automação em
 * vez de cair num padrão. Um "1" lido como um dia quando a pessoa quis dizer
 * um minuto dispararia o alerta no dia seguinte, e ninguém ligaria uma coisa à
 * outra.
 */
export const prazoEmMinutos = (gatilho?: any): number | null => {
  if (!gatilho) return null;

  const bruto =
    gatilho.minutes !== undefined && gatilho.minutes !== null && gatilho.minutes !== ""
      ? Number(gatilho.minutes)
      : gatilho.days !== undefined && gatilho.days !== null && gatilho.days !== ""
      ? Number(gatilho.days) * 1440
      : NaN;

  if (!Number.isFinite(bruto)) return null;

  const minutos = Math.round(bruto);
  if (minutos < PRAZO_MINIMO_MIN || minutos > PRAZO_MAXIMO_MIN) return null;

  return minutos;
};

export interface JanelaDoAlerta {
  /** o card entrou na coluna ATÉ aqui — ou seja, o prazo já estourou */
  entrouAte: Date;
  /** ...e DEPOIS daqui — ou seja, estourou já com a regra valendo */
  entrouDepoisDe: Date;
}

/**
 * Quais cards alertar AGORA — e, principalmente, quais não.
 *
 * Decisão do Fabio em 2026-09-25, e o número é o motivo: a mediana de tempo
 * na coluna é de **267 horas (11 dias)** e **13.953 dos 15.090 cards (92%)**
 * estão na coluna há mais de 24h. Ligar "alertar com 2h" numa coluna dessas,
 * sem esta janela, dispararia o passivo inteiro — centenas de popups em cima
 * de uma pessoa, por uma regra que ela acabou de criar.
 *
 * A régua é: **alerta quem ESTOURA o prazo depois de a regra passar a valer.**
 * Quem já tinha estourado antes fica quieto para sempre; quem ainda estava
 * dentro do prazo alerta normalmente quando o completar.
 *
 * Isso se resolve inteiro em duas datas, sem escrever marcador nenhum no
 * passivo:
 *
 * ```
 * instante em que o card estoura = entrouNaColuna + prazo
 * alerta se:  valeDesde <= entrouNaColuna + prazo <= agora
 * ou seja:    valeDesde - prazo <= entrouNaColuna <= agora - prazo
 * ```
 */
export const janelaDoAlerta = (
  prazoMinutos: number,
  valeDesde: Date,
  agora: Date = new Date()
): JanelaDoAlerta => {
  const prazoMs = prazoMinutos * 60 * 1000;

  return {
    entrouAte: new Date(agora.getTime() - prazoMs),
    entrouDepoisDe: new Date(valeDesde.getTime() - prazoMs)
  };
};

/**
 * O prazo por extenso, para a tela e para o texto padrão do alerta.
 *
 * Em PORTUGUÊS e arredondado para a unidade que a pessoa escreveu: "2 horas" e
 * não "120 minutos", "3 dias" e não "4.320 minutos". Quem lê o alerta no meio
 * de um atendimento não converte nada de cabeça.
 */
export const prazoPorExtenso = (minutos: number): string => {
  if (minutos < 60) return `${minutos} min`;

  if (minutos % 1440 === 0) {
    const dias = minutos / 1440;
    return dias === 1 ? "1 dia" : `${dias} dias`;
  }

  if (minutos % 60 === 0) {
    const horas = minutos / 60;
    return horas === 1 ? "1 hora" : `${horas} horas`;
  }

  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return `${horas}h${String(resto).padStart(2, "0")}`;
};
