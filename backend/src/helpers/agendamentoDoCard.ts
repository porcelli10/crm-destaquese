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

/**
 * A data que o agente escreveu, quando dá para ler.
 *
 * O campo é texto livre: o agente grava "2026-09-20 14:00", uma pessoa grava
 * "20/09/2026 14h". Aceita ISO (`Date.parse`) e `dd/mm/aaaa [hh:mm]`; o que
 * não couber nisso vira `null`, e a O.S. nasce SEM previsão — nunca com a
 * data de hoje, que afirmaria um prazo que ninguém combinou.
 */
export const dataAgendada = (valor: unknown): Date | null => {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  const br = texto.match(
    /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s+(?:às\s+)?(\d{1,2})(?::(\d{2}))?h?)?$/i
  );
  if (br) {
    const [, d, m, a, h, min] = br;
    const data = new Date(
      Number(a),
      Number(m) - 1,
      Number(d),
      Number(h ?? 0),
      Number(min ?? 0)
    );
    return Number.isNaN(data.getTime()) ? null : data;
  }

  const ms = Date.parse(texto);
  if (Number.isNaN(ms)) return null;
  return new Date(ms);
};
