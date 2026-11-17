import {
  format,
  isSameDay,
  isSameYear,
  differenceInCalendarDays,
  parseISO,
} from "date-fns";
import { ptBR } from "date-fns/locale";

/*
 * O separador de dias da conversa, no formato do WhatsApp:
 *
 *   hoje                      -> "Hoje"
 *   ontem                     -> "Ontem"
 *   nos últimos 7 dias        -> "Segunda-feira"
 *   neste ano                 -> "12 de novembro"
 *   outro ano                 -> "12 de novembro de 2025"
 *
 * O dia é o do NAVEGADOR de quem lê, como a hora que cada balão já mostra —
 * as duas têm de concordar, senão uma mensagem das 23h apareceria sob o dia
 * seguinte.
 */

const paraData = (valor) =>
  valor instanceof Date ? valor : parseISO(String(valor));

export const rotuloDoDia = (quando, agora = new Date()) => {
  const dia = paraData(quando);
  if (Number.isNaN(dia.getTime())) return "";

  const diferenca = differenceInCalendarDays(agora, dia);
  if (diferenca === 0) return "Hoje";
  if (diferenca === 1) return "Ontem";

  // Mensagem com data no futuro (relógio do servidor adiantado) cai na data
  // por extenso, nunca num "Segunda-feira" que leria como passado.
  if (diferenca > 1 && diferenca < 7) {
    const semana = format(dia, "EEEE", { locale: ptBR });
    return semana.charAt(0).toUpperCase() + semana.slice(1);
  }

  return isSameYear(dia, agora)
    ? format(dia, "d 'de' MMMM", { locale: ptBR })
    : format(dia, "d 'de' MMMM 'de' yyyy", { locale: ptBR });
};

// A mensagem abre um dia novo? A primeira da lista sempre abre.
export const abreDiaNovo = (mensagens, indice) => {
  if (indice === 0) return true;
  const atual = mensagens[indice];
  const anterior = mensagens[indice - 1];
  if (!atual || !anterior) return false;
  return !isSameDay(paraData(atual.createdAt), paraData(anterior.createdAt));
};

// Data e hora completas, para a dica sobre a hora do balão.
export const dataEHoraCompletas = (quando) => {
  const dia = paraData(quando);
  if (Number.isNaN(dia.getTime())) return "";
  return format(dia, "dd/MM/yyyy 'às' HH:mm", { locale: ptBR });
};
