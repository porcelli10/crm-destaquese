/*
 * O horário de expediente da empresa, lido de `Companies.schedules`.
 *
 * É o mesmo JSON que a aba Configurações › Horários de Expediente grava (uma
 * entrada por dia da semana: `weekdayEn`, `startTime`, `endTime` em "HH:MM";
 * dia sem horário vem com as duas strings vazias). O `VerifyCurrentSchedule`
 * do canal Baileys lê a mesma coluna, em SQL; esta é a leitura em memória, para
 * quem precisa também da PRÓXIMA abertura — que o SQL não responde.
 *
 * ## O fuso é o do Brasil, cravado — como no resto do projeto
 *
 * O container roda em UTC. Comparar "09:00" com a hora do processo diria que a
 * loja abre às 06:00 de Brasília e fecha três horas antes do que o admin
 * configurou. `-03:00` é o mesmo valor do `config/database.ts` e do
 * `periodoDoRelatorio` (o Brasil não tem horário de verão desde 2019). Se um
 * dia houver empresa em outro fuso, o lugar de guardar isso é a empresa, não
 * este arquivo.
 */

export interface FaixaDoDia {
  weekdayEn?: string;
  startTime?: string;
  endTime?: string;
}

const FUSO_MS = -3 * 60 * 60 * 1000;
const UM_DIA = 24 * 60 * 60 * 1000;

const DIAS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday"
];

const HORA = /^(\d{1,2}):(\d{2})$/;

/** "09:30" → minutos desde a meia-noite; inválido → null. */
const minutos = (hhmm: unknown): number | null => {
  const m = HORA.exec(String(hhmm ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 23 || min > 59) return null;
  return h * 60 + min;
};

interface FaixaValida {
  dia: number;
  inicio: number;
  fim: number;
}

/**
 * Só as entradas que dizem alguma coisa: dia reconhecido, início e fim
 * legíveis, e início antes do fim. O resto é "fechado neste dia" — inclusive a
 * faixa invertida ("18:00" a "09:00"), que seria lida como um expediente que
 * nunca acontece e é mais provavelmente um erro de digitação.
 */
const faixasValidas = (schedules: unknown): FaixaValida[] => {
  if (!Array.isArray(schedules)) return [];
  const faixas: FaixaValida[] = [];
  for (const f of schedules as FaixaDoDia[]) {
    const dia = DIAS.indexOf(String(f?.weekdayEn ?? "").toLowerCase());
    const inicio = minutos(f?.startTime);
    const fim = minutos(f?.endTime);
    if (dia < 0 || inicio === null || fim === null || inicio >= fim) continue;
    faixas.push({ dia, inicio, fim });
  }
  return faixas;
};

/** A empresa configurou ao menos um dia com horário? */
export const expedienteConfigurado = (schedules: unknown): boolean =>
  faixasValidas(schedules).length > 0;

/** O instante em partes locais (Brasil). */
const local = (instante: number) => {
  const d = new Date(instante + FUSO_MS);
  return {
    dia: d.getUTCDay(),
    minutosDoDia: d.getUTCHours() * 60 + d.getUTCMinutes(),
    meiaNoite: Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - FUSO_MS
  };
};

/**
 * Está dentro do expediente agora?
 *
 * Sem expediente configurado responde **true**: a empresa que nunca preencheu
 * a aba não pediu para segurar nada, e "respeitar horário" numa empresa sem
 * horário tem de ser o comportamento de sempre — não uma automação que nunca
 * dispara. Quem chama avisa disso na tela.
 */
export const dentroDoExpediente = (
  schedules: unknown,
  agora: number = Date.now()
): boolean => {
  const faixas = faixasValidas(schedules);
  if (!faixas.length) return true;
  const { dia, minutosDoDia } = local(agora);
  return faixas.some(
    f => f.dia === dia && minutosDoDia >= f.inicio && minutosDoDia <= f.fim
  );
};

/**
 * O próximo instante em que o expediente ABRE, a partir de `agora`.
 *
 * Hoje, se a abertura de hoje ainda não chegou; senão o primeiro dos sete
 * dias seguintes com horário. `null` quando não há expediente configurado —
 * não há o que esperar. Dentro do expediente devolve `agora`: quem chama não
 * precisa perguntar duas vezes.
 */
export const proximaAbertura = (
  schedules: unknown,
  agora: number = Date.now()
): number | null => {
  const faixas = faixasValidas(schedules);
  if (!faixas.length) return null;
  if (dentroDoExpediente(schedules, agora)) return agora;

  const { dia, minutosDoDia, meiaNoite } = local(agora);
  for (let passo = 0; passo <= 7; passo += 1) {
    const diaAlvo = (dia + passo) % 7;
    const candidatas = faixas
      .filter(f => f.dia === diaAlvo && (passo > 0 || f.inicio > minutosDoDia))
      .sort((a, b) => a.inicio - b.inicio);
    if (candidatas.length) {
      return meiaNoite + passo * UM_DIA + candidatas[0].inicio * 60 * 1000;
    }
  }
  return null;
};

/**
 * O instante em partes LOCAIS (Brasil): dia da semana (0 = domingo) e minutos
 * desde a meia-noite. Exportado para quem precisa da mesma leitura de fuso —
 * a execução recorrente das automações usa exatamente esta.
 */
export const partesLocais = (
  instante: number
): { dia: number; minutosDoDia: number } => {
  const { dia, minutosDoDia } = local(instante);
  return { dia, minutosDoDia };
};

/** "09:30" → minutos desde a meia-noite; inválido → null. */
export const minutosDoHorario = minutos;

/*
 * ## Horário de silêncio do funil de mensagens (2026-10-23)
 *
 * Os passos do funil são agendados todos de uma vez, cada um com atraso fixo
 * contado da entrada na coluna — o "1 h depois" de um orçamento mandado às 23h
 * saía à meia-noite. Medido no "Follow-up de orçamento" (10 dias): 21 de 503
 * mensagens entre 22h e 7h (Lídia 00h–03h).
 *
 * Nenhuma das 31 empresas com esse funil preencheu a aba de expediente, então
 * só "respeitar o expediente" não mudaria nada: sem expediente vale uma janela
 * fixa de silêncio, 21:00–08:00 de Brasília, todos os dias.
 */
export const SILENCIO_INICIO_MIN = 21 * 60;
export const SILENCIO_FIM_MIN = 8 * 60;

/**
 * Quando um passo de funil pode sair, a partir de `agora`. `agora` = já.
 *
 * Com expediente configurado manda o expediente (próxima abertura). Sem ele,
 * fora da janela de silêncio sai já; dentro, às 08:00 seguintes.
 */
export const liberadoParaEnviarEm = (
  schedules: unknown,
  agora: number = Date.now()
): number => {
  if (expedienteConfigurado(schedules)) {
    return proximaAbertura(schedules, agora) ?? agora;
  }
  const { minutosDoDia, meiaNoite } = local(agora);
  if (minutosDoDia >= SILENCIO_FIM_MIN && minutosDoDia < SILENCIO_INICIO_MIN) {
    return agora;
  }
  const dia = minutosDoDia >= SILENCIO_INICIO_MIN ? meiaNoite + UM_DIA : meiaNoite;
  return dia + SILENCIO_FIM_MIN * 60 * 1000;
};
