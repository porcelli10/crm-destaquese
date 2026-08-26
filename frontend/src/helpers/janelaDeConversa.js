/**
 * A janela de conversação do WhatsApp: 24h a partir da última mensagem do
 * CLIENTE. Passado esse prazo, só sai template — a Meta recusa o resto.
 *
 * Os dois números são da Meta, não escolha nossa, e a régua precisa ser UMA:
 * até 2026-08-26 o limiar de 24h estava escrito em `ConversationWindow` e em
 * `PainelTicketCard`, e o de 6h só no segundo. O resultado era o painel dizer
 * "está acabando" em âmbar enquanto a conversa aberta ao lado mostrava o selo
 * verde — a mesma janela, contada por duas réguas, com respostas diferentes na
 * mesma tela.
 */
export const JANELA_MS = 24 * 60 * 60 * 1000;

/**
 * Abaixo disto o indicador fica âmbar: ainda dá para responder, mas está
 * acabando. Seis horas é o que sobra de um turno — é o aviso que ainda permite
 * fazer alguma coisa a respeito.
 */
export const ALERTA_MS = 6 * 60 * 60 * 1000;

/**
 * Em que pé está a janela.
 *
 * `"sem"` NÃO é o mesmo que `"fechada"`: é canal sem janela nenhuma, ou
 * cliente que nunca escreveu. Pintar de vermelho afirmaria um bloqueio que não
 * existe, e de verde afirmaria uma janela que ninguém mediu.
 */
export const estadoDaJanela = (lastInboundAt, agora = Date.now()) => {
  if (!lastInboundAt) return "sem";

  const base = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(base)) return "sem";

  const sobra = base + JANELA_MS - agora;
  if (sobra <= 0) return "fechada";
  if (sobra <= ALERTA_MS) return "acabando";
  return "aberta";
};

/** Milissegundos que faltam, ou `null` quando não há janela para medir. */
export const sobraDaJanela = (lastInboundAt, agora = Date.now()) => {
  if (!lastInboundAt) return null;
  const base = new Date(lastInboundAt).getTime();
  if (!Number.isFinite(base)) return null;
  return Math.max(0, base + JANELA_MS - agora);
};

/**
 * A janela só existe no canal oficial (Meta Cloud API). Nos outros não há
 * bloqueio nenhum, e um indicador ali afirmaria uma regra que não se aplica —
 * mesma régua que já vale no `ConversationWindow` e no Painel Ao Vivo.
 */
export const canalTemJanela = (channel) => channel === "official";

/** "3h 12m", "45m", "2m" — o que sobra, sem segundos. */
export const formatarSobra = (ms) => {
  if (ms === null || ms === undefined) return null;
  const minutos = Math.floor(ms / 60000);
  if (minutos <= 0) return "menos de 1 minuto";
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  if (horas <= 0) return `${resto}m`;
  return resto > 0 ? `${horas}h ${resto}m` : `${horas}h`;
};
