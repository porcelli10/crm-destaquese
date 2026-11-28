import { dentroDoExpediente, expedienteConfigurado } from "./horarioDeExpediente";

/**
 * "Cliente esperando na aba Suporte" (2026-11-28, Fábio: "vale para toda a base").
 *
 * Medido em 7 dias (21–28/11, 61 empresas): 5.125 entradas no Suporte; só 30% tiveram a 1ª resposta
 * humana em até 15 min e 1.159 nunca tiveram (589 em horário comercial). O gatilho de coluna
 * `client_waiting` não alcança esses leads: "Suporte" é etiqueta (não coluna do funil) e o atendimento
 * na aba Suporte está `pending`. Este aviso é do sistema, igual para todas as empresas.
 *
 * Setting da empresa `avisoSuporteMinutos`: ausente = 15; "0" = desligado; 1–240 = minutos.
 */
export const CHAVE_AVISO_SUPORTE = "avisoSuporteMinutos";
/** Gravado na 1ª passada de cada empresa: espera que começou antes não dispara (sem passivo). */
export const CHAVE_AVISO_SUPORTE_DESDE = "avisoSuporteDesde";
export const MINUTOS_PADRAO = 15;
const MINUTOS_TETO = 240;

/** Puro: minutos do aviso a partir do valor da Setting; null = desligado. */
export const minutosDoAvisoSuporte = (valor: string | null | undefined): number | null => {
  if (valor === null || valor === undefined || String(valor).trim() === "") return MINUTOS_PADRAO;
  const n = Math.round(Number(String(valor).trim()));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.min(n, MINUTOS_TETO);
};

/** Expediente usado quando a empresa não cadastrou o dela: seg–sex 8h–18h, sáb 8h–12h (horário de Brasília). */
export const EXPEDIENTE_PADRAO = [
  ...["monday", "tuesday", "wednesday", "thursday", "friday"].map(weekdayEn => ({
    weekdayEn,
    startTime: "08:00",
    endTime: "18:00"
  })),
  { weekdayEn: "saturday", startTime: "08:00", endTime: "12:00" }
];

/** Puro: é hora de avisar? Expediente da empresa; sem expediente cadastrado, o padrão (nunca de madrugada). */
export const horaDeAvisarSuporte = (schedules: unknown, agora: number = Date.now()): boolean =>
  dentroDoExpediente(expedienteConfigurado(schedules) ? schedules : EXPEDIENTE_PADRAO, agora);

/**
 * Puro: desde quando o cliente espera. A espera começa no que vier DEPOIS: a entrada no Suporte
 * (a fala que pediu ajuda costuma vir antes da transferência) ou a primeira fala dele depois da
 * última resposta humana.
 */
export const inicioDaEspera = (entrouNoSuporte: Date, primeiraFalaSemResposta: Date | null): Date =>
  primeiraFalaSemResposta && primeiraFalaSemResposta > entrouNoSuporte ? primeiraFalaSemResposta : entrouNoSuporte;

/** Puro: texto do aviso no painel. */
export const mensagemDoAvisoSuporte = (minutos: number): string =>
  `Cliente na aba Suporte sem resposta da equipe há ${minutos} min`;
