import {
  minutosDoHorario,
  partesLocais
} from "../../helpers/horarioDeExpediente";

/**
 * O gatilho "Execução recorrente" de uma automação de coluna, como o builder
 * grava em `triggers`:
 *
 *   { type: "recurring", weekdays: ["saturday"], time: "09:00" }
 *
 * `weekdays` são os nomes em inglês, os mesmos do horário de expediente
 * (`weekdayEn`), para as duas telas falarem o mesmo vocabulário; `time` é
 * "HH:MM" no fuso do Brasil.
 */
export interface GatilhoRecorrente {
  type: "recurring";
  weekdays?: string[];
  time?: string;
}

export const EVENTO_RECORRENTE = "recurring";

const DIAS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday"
];

/** A cada quantos minutos o monitor passa. A janela de "é agora" é esta. */
export const INTERVALO_DO_MONITOR_MIN = 5;

export const gatilhoRecorrente = (
  triggers: unknown
): GatilhoRecorrente | null => {
  if (!Array.isArray(triggers)) return null;
  const t = triggers.find((x: any) => x && x.type === EVENTO_RECORRENTE);
  return t || null;
};

/**
 * O gatilho está bem formado? Ao menos um dia reconhecido e um horário
 * legível. Sem isso a automação nunca dispara — e é o que o builder confere
 * antes de salvar, para o erro aparecer na tela e não num cron mudo.
 */
export const recorrenciaValida = (t: GatilhoRecorrente | null): boolean => {
  if (!t) return false;
  const dias = (t.weekdays || []).filter(d => DIAS.includes(String(d)));
  return dias.length > 0 && minutosDoHorario(t.time) !== null;
};

/**
 * É agora?
 *
 * O monitor passa a cada `INTERVALO_DO_MONITOR_MIN` minutos, então "agora" é
 * a janela `(agora - intervalo, agora]`, no fuso do Brasil: o horário
 * configurado cai em exatamente UMA passada — sem marcador de "já rodou hoje"
 * para manter, e sem disparar duas vezes quando o cron atrasa um pouco. Um
 * horário que caia no fim da janela (23:58 com passada às 00:00) vira do dia
 * seguinte — cabe a `partesLocais` decidir o dia, não a este arquivo.
 *
 * Um card que ENTRA na coluna às 10h com o horário marcado para 9h não recebe
 * nada até o próximo dia marcado: a janela já passou. É o que "todo sábado às
 * 9h" quer dizer.
 */
export const estaNaHora = (
  t: GatilhoRecorrente | null,
  agora: number = Date.now(),
  intervaloMin: number = INTERVALO_DO_MONITOR_MIN
): boolean => {
  if (!recorrenciaValida(t)) return false;
  const alvo = minutosDoHorario(t!.time) as number;
  const dias = new Set(
    (t!.weekdays || []).map(d => DIAS.indexOf(String(d))).filter(d => d >= 0)
  );

  // A janela pode cruzar a meia-noite: (23:57, 00:02]. Confere o instante de
  // agora e o de `intervalo` minutos atrás, cada um com o próprio dia.
  const fim = partesLocais(agora);
  const inicio = partesLocais(agora - intervaloMin * 60 * 1000);

  if (fim.dia === inicio.dia) {
    return (
      dias.has(fim.dia) && alvo > inicio.minutosDoDia && alvo <= fim.minutosDoDia
    );
  }
  // Cruzou a meia-noite: o fim da véspera OU o começo de hoje.
  return (
    (dias.has(inicio.dia) && alvo > inicio.minutosDoDia) ||
    (dias.has(fim.dia) && alvo <= fim.minutosDoDia)
  );
};
