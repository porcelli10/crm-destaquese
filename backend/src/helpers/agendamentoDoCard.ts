import {
  NOME_DA_ETIQUETA_DE_AGENDAMENTO,
  NOME_DO_CAMPO_DE_AGENDAMENTO
} from "../services/ReportService/agendamento";

/*
 * "Este card acabou de ser AGENDADO?" — a régua, sem rede.
 *
 * São os MESMOS dois sinais que o relatório de agendamento conta, e é de
 * propósito que venham de lá: o campo "Data de agendamento" (o agente de IA o
 * escreve no instante em que agenda) e a coluna "Agendado" (para onde o card
 * é movido, pelo agente ou por uma pessoa). Uma régua própria aqui divergiria
 * da do relatório, e o sintoma seria "o relatório conta o agendamento e a O.S.
 * não nasceu" — sem erro em lugar nenhum.
 */

/** Chave em `Settings`: `enabled` cria a O.S. ao agendar; ausente = desligado. */
export const CHAVE_OS_AO_AGENDAR = "serviceOrderOnSchedule";

const normalizar = (nome: unknown): string =>
  String(nome ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();

export const ehCampoDeAgendamento = (nome: unknown): boolean =>
  normalizar(nome) === NOME_DO_CAMPO_DE_AGENDAMENTO;

export const ehColunaDeAgendamento = (nome: unknown): boolean =>
  normalizar(nome) === NOME_DA_ETIQUETA_DE_AGENDAMENTO;

const UM_DIA_MS = 24 * 60 * 60 * 1000;

/**
 * A data que o agente escreveu, quando dá para ler.
 *
 * O campo é texto livre. O agente grava o rótulo da agenda dele —
 * `"sexta, 11/07 às 14:00"`, ou `"quinta, 18/09 de manhã"` quando a loja agenda
 * por período (conferido em `lib/agendamento.ts` do agente: `rotulo` e
 * `rotuloPeriodo`) — e uma pessoa grava "20/09/2026 14h" ou ISO. Aceita:
 *
 * - ISO (`Date.parse`);
 * - `[dia-da-semana,] dd/mm[/aaaa] [às hh:mm | hhh | de manhã | à tarde]`.
 *
 * **Sem ano, o ano é o mais próximo NO FUTURO**: agendamento é sempre para a
 * frente, e "11/07" gravado em dezembro é o julho seguinte. Período ("de
 * manhã") não vira hora — a O.S. fica com o dia, sem inventar 09:00.
 *
 * O que não couber nisso vira `null`, e a O.S. nasce SEM previsão — nunca
 * com a data de hoje, que afirmaria um prazo que ninguém combinou.
 */
export const dataAgendada = (
  valor: unknown,
  agora: Date = new Date()
): Date | null => {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  // "sexta, 11/07 às 14:00" → "11/07 às 14:00"
  const semDiaDaSemana = texto.replace(/^[a-záéíóúâêôãõç-]+(?:-feira)?,\s*/i, "");

  const br = semDiaDaSemana.match(
    /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?:\s+(?:às\s+)?(\d{1,2})(?::(\d{2}))?h?|\s+(?:de\s+manhã|à\s+tarde|de\s+tarde|à\s+noite))?$/i
  );
  if (br) {
    const [, d, m, a, h, min] = br;
    const montar = (ano: number) =>
      new Date(ano, Number(m) - 1, Number(d), Number(h ?? 0), Number(min ?? 0));

    let data = montar(a ? Number(a) : agora.getFullYear());
    if (Number.isNaN(data.getTime())) return null;
    // Sem ano e já passou há mais de um dia: é o ano que vem.
    if (!a && data.getTime() < agora.getTime() - UM_DIA_MS) {
      data = montar(agora.getFullYear() + 1);
    }
    return data;
  }

  const ms = Date.parse(texto);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
};
