/**
 * Presença no agendamento (2026-12-02) — a régua, sem rede.
 *
 * O card na coluna de agendamento ganha o botão "Registrar presença". Se a
 * hora combinada passa, mais a tolerância, sem a presença registrada, o card
 * vai sozinho para a coluna de falta ("Não compareceu"). 30 minutos antes
 * disso, a equipe recebe um aviso no painel.
 *
 * Decisões do Fabio em 2026-12-02: tolerância ajustável (padrão 1 hora),
 * agendamento só com período vence às 12:00 ("de manhã") / 18:00 ("à tarde"),
 * o botão só REGISTRA (não move o card), e há aviso antes de mover.
 */

/** `enabled` liga por empresa. Ausente = desligado. */
export const CHAVE_PRESENCA = "presencaAgendamento";
/** Tolerância em minutos depois da hora combinada. */
export const CHAVE_PRESENCA_MINUTOS = "presencaAgendamentoMinutos";
/**
 * Quando a opção foi ligada (ISO). Gravada pelo `UpdateSettingService` no
 * instante em que o interruptor passa a `enabled`. É a janela que mantém o
 * passivo quieto: só se move o agendamento cujo prazo vence DEPOIS disto.
 * Medido em 02/12/2026: 3.068 cards em "Agendado", 2.197 parados há mais de
 * 7 dias — sem a janela, a primeira rodada levaria todos para "Não
 * compareceu" e o funil Reagendamento mandaria template para cada um.
 */
export const CHAVE_PRESENCA_DESDE = "presencaAgendamentoDesde";

/**
 * As colunas escolhidas pela empresa (2026-12-03): JSON
 * `[{ "origem": <tagId>, "destino": <tagId> }]`. `origem` é a coluna em que o
 * card ganha o botão "Registrar presença"; `destino`, para onde vai se a
 * presença não for registrada. Vazio/ausente = a regra automática
 * (`ehColunaDeAgendamento` → `ehColunaDeFalta` do mesmo funil).
 */
export const CHAVE_PRESENCA_REGRAS = "presencaAgendamentoRegras";

export interface RegraDaPresenca {
  origem: number;
  destino: number;
}

/**
 * Lê as regras gravadas. Lixo vira lista vazia (= regra automática), item
 * inválido sai, origem igual ao destino sai (o card nunca andaria), e a mesma
 * origem repetida fica com a primeira.
 */
export const lerRegrasDaPresenca = (valor: unknown): RegraDaPresenca[] => {
  let lista: unknown;
  try {
    lista = typeof valor === "string" ? JSON.parse(valor) : valor;
  } catch {
    return [];
  }
  if (!Array.isArray(lista)) return [];
  const vistas = new Set<number>();
  const regras: RegraDaPresenca[] = [];
  for (const item of lista) {
    const origem = Number((item as any)?.origem);
    const destino = Number((item as any)?.destino);
    if (!Number.isInteger(origem) || origem <= 0) continue;
    if (!Number.isInteger(destino) || destino <= 0) continue;
    if (origem === destino || vistas.has(origem)) continue;
    vistas.add(origem);
    regras.push({ origem, destino });
  }
  return regras;
};

/** Marcadores internos em `TicketCustomFields` (o "_" esconde do card). */
export const MARCADOR_AVISO = "_presenca_aviso";

export const TOLERANCIA_PADRAO_MIN = 60;
export const TOLERANCIA_MINIMA_MIN = 30;
export const TOLERANCIA_MAXIMA_MIN = 24 * 60;
/** O aviso sai este tanto antes de o card ser movido. */
export const AVISO_ANTES_MIN = 30;

const MIN = 60 * 1000;
/** O Brasil não tem horário de verão desde 2019; o container roda em UTC. */
const OFFSET_BRASIL_H = 3;

export const toleranciaEmMinutos = (valor: unknown): number => {
  const n = Number(valor);
  if (!Number.isInteger(n)) return TOLERANCIA_PADRAO_MIN;
  if (n < TOLERANCIA_MINIMA_MIN) return TOLERANCIA_MINIMA_MIN;
  if (n > TOLERANCIA_MAXIMA_MIN) return TOLERANCIA_MAXIMA_MIN;
  return n;
};

/** Hora do Brasil (dia/mês/ano/hora/min) → instante, com -03:00 explícito. */
const instanteDoBrasil = (
  ano: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number
): Date | null => {
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  if (hora < 0 || hora > 23 || minuto < 0 || minuto > 59) return null;
  const d = new Date(Date.UTC(ano, mes - 1, dia, hora + OFFSET_BRASIL_H, minuto));
  // 31/02 vira 03/03 no Date: recusa em vez de inventar um dia.
  const conferir = new Date(d.getTime() - OFFSET_BRASIL_H * 60 * MIN);
  if (conferir.getUTCDate() !== dia || conferir.getUTCMonth() !== mes - 1) return null;
  return d;
};

const HORA_DO_PERIODO: Record<string, number> = {
  manha: 12,
  tarde: 18,
  noite: 22
};

const semAcento = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

/**
 * A hora LIMITE do agendamento, lida do campo "Data de agendamento".
 *
 * Diferente de `dataAgendada` (helpers/agendamentoDoCard), que serve à O.S.:
 * - o fuso é o do Brasil, explícito — `dataAgendada` usa o fuso do processo,
 *   que em produção é UTC, e o card cairia 3 horas antes;
 * - período vira a hora em que o período ACABA (manhã 12:00, tarde 18:00,
 *   noite 22:00): quem marcou "de manhã" pode chegar até o meio-dia;
 * - só data, sem hora nem período, é `null` — sem hora combinada não há como
 *   afirmar falta;
 * - sem ano, vale o ano (anterior, atual ou seguinte) que deixa a data mais
 *   PERTO de agora: "02/01" escrito em 30/12 é o janeiro seguinte, e "30/12"
 *   lido em 02/01 é o dezembro que passou.
 */
export const horarioDoAgendamento = (
  valor: unknown,
  agora: Date = new Date()
): Date | null => {
  const texto = String(valor ?? "").trim();
  if (!texto) return null;

  const semDiaDaSemana = texto.replace(/^[a-záéíóúâêôãõç-]+(?:-feira)?,\s*/i, "");
  const br = semAcento(semDiaDaSemana).match(
    /^(\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?\s+(?:(?:as\s+)?(\d{1,2})(?::(\d{2}))?\s*h?|(?:de|a|da|pela)\s+(manha|tarde|noite))$/i
  );
  if (br) {
    const [, d, m, a, h, min, periodo] = br;
    const hora = periodo ? HORA_DO_PERIODO[periodo.toLowerCase()] : Number(h);
    const minuto = periodo ? 0 : Number(min ?? 0);
    const montar = (ano: number) => instanteDoBrasil(ano, Number(m), Number(d), hora, minuto);

    if (a) return montar(Number(a));

    const anoNoBrasil = new Date(agora.getTime() - OFFSET_BRASIL_H * 60 * MIN).getUTCFullYear();
    const candidatos = [anoNoBrasil - 1, anoNoBrasil, anoNoBrasil + 1]
      .map(montar)
      .filter((x): x is Date => !!x);
    if (!candidatos.length) return null;
    return candidatos.reduce((melhor, c) =>
      Math.abs(c.getTime() - agora.getTime()) < Math.abs(melhor.getTime() - agora.getTime())
        ? c
        : melhor
    );
  }

  // ISO com hora. Sem fuso, é hora do Brasil (quem digita no painel pensa nela).
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/);
  if (!iso) return null;
  if (/(Z|[+-]\d{2}:?\d{2})$/i.test(texto)) {
    const ms = Date.parse(texto);
    return Number.isNaN(ms) ? null : new Date(ms);
  }
  const [, ano, mes, dia, hh, mm] = iso;
  return instanteDoBrasil(Number(ano), Number(mes), Number(dia), Number(hh), Number(mm));
};

export type AcaoDaPresenca = "nada" | "avisar" | "mover";

/**
 * O que fazer com um card agora.
 *
 * - `limite` = horário + tolerância. Passou dele sem presença → `mover`.
 * - entre `limite - 30 min` e `limite` → `avisar` (uma vez por horário; quem
 *   chama confere o marcador).
 * - **o limite tem de vencer DEPOIS de a opção ser ligada** (`desde`); antes
 *   disso é passivo e fica quieto para sempre.
 * - presença registrada → `nada`.
 */
export const acaoDaPresenca = ({
  horario,
  toleranciaMin,
  desde,
  agora = new Date(),
  temPresenca
}: {
  horario: Date | null;
  toleranciaMin: number;
  desde: Date | null;
  agora?: Date;
  temPresenca: boolean;
}): AcaoDaPresenca => {
  if (!horario || !desde || temPresenca) return "nada";
  const limite = horario.getTime() + toleranciaMin * MIN;
  if (limite < desde.getTime()) return "nada";
  const t = agora.getTime();
  if (t >= limite) return "mover";
  if (t >= limite - AVISO_ANTES_MIN * MIN) return "avisar";
  return "nada";
};

export const limiteDaPresenca = (horario: Date, toleranciaMin: number): Date =>
  new Date(horario.getTime() + toleranciaMin * MIN);

/** "14:30", no horário do Brasil. */
export const horaDoBrasil = (d: Date): string => {
  const b = new Date(d.getTime() - OFFSET_BRASIL_H * 60 * MIN);
  return `${String(b.getUTCHours()).padStart(2, "0")}:${String(b.getUTCMinutes()).padStart(2, "0")}`;
};

const normalizarNome = (nome: unknown): string =>
  semAcento(String(nome ?? ""))
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** A coluna de agendamento: papel 'scheduled', ou sem papel e nome "Agendado". */
export const ehColunaDeAgendamento = (tag: { name?: string; papel?: string | null }): boolean =>
  tag.papel === "scheduled" || (!tag.papel && normalizarNome(tag.name) === "agendado");

/** A coluna de falta: papel 'no_show', ou sem papel e nome "Não compareceu". */
export const ehColunaDeFalta = (tag: { name?: string; papel?: string | null }): boolean =>
  tag.papel === "no_show" || (!tag.papel && normalizarNome(tag.name) === "nao compareceu");

/**
 * As opções do botão "Registrar presença" (2026-12-03): JSON
 * `[{ "nome": "Fechou", "destino": <tagId|null> }]`. Com opções, o botão abre
 * um popup e a pessoa escolhe o resultado; o nome vai para a linha do tempo e,
 * se a opção tiver coluna, o card é levado para ela. Vazio/ausente = o botão
 * registra direto, como antes (não move).
 */
export const CHAVE_PRESENCA_OPCOES = "presencaAgendamentoOpcoes";
export const MAX_OPCOES_DA_PRESENCA = 8;
export const TAMANHO_DO_NOME_DA_OPCAO = 40;

export interface OpcaoDaPresenca {
  nome: string;
  destino: number | null;
}

/**
 * Lê as opções gravadas. Lixo vira lista vazia, nome em branco sai, nome
 * repetido (sem acento/maiúscula) fica com o primeiro, destino inválido vira
 * nulo (a opção só registra), e o teto é de 8.
 */
export const lerOpcoesDaPresenca = (valor: unknown): OpcaoDaPresenca[] => {
  let lista: unknown;
  try {
    lista = typeof valor === "string" ? JSON.parse(valor) : valor;
  } catch {
    return [];
  }
  if (!Array.isArray(lista)) return [];
  const vistos = new Set<string>();
  const opcoes: OpcaoDaPresenca[] = [];
  for (const item of lista) {
    const nome = String((item as any)?.nome ?? "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, TAMANHO_DO_NOME_DA_OPCAO);
    if (!nome) continue;
    const chave = normalizarNome(nome);
    if (vistos.has(chave)) continue;
    vistos.add(chave);
    const d = Number((item as any)?.destino);
    opcoes.push({ nome, destino: Number.isInteger(d) && d > 0 ? d : null });
    if (opcoes.length >= MAX_OPCOES_DA_PRESENCA) break;
  }
  return opcoes;
};

/** A opção escolhida, pelo nome (sem acento/maiúscula). */
export const acharOpcaoDaPresenca = (
  opcoes: OpcaoDaPresenca[],
  nome: unknown
): OpcaoDaPresenca | null => {
  const chave = normalizarNome(nome);
  if (!chave) return null;
  return opcoes.find(o => normalizarNome(o.nome) === chave) || null;
};
