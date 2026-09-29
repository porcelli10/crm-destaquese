/**
 * Regras puras de "ligar pelo CRM", sem nada de provedor. O que depende do
 * provedor (formato da API) mora em `services/VoipServices`.
 */
import { comNonoDigito } from "./avisoDeLigacao";

/**
 * Ramal tem de 2 a 6 dígitos. Acima disso é número de telefone — o menor
 * telefone que aceitamos já tem DDD (10 dígitos).
 */
export const ehRamal = (valor?: string | null): boolean =>
  /^\d{2,6}$/.test(String(valor || ""));

/**
 * O que toca primeiro para o atendente — RAMAL ou CELULAR (decisão do Fabio
 * em 2026-09-29: "aceitar os dois"), como deve ser gravado.
 *
 * - `undefined` → não mexe no gravado (Perfil e troca de foto salvam pela
 *   mesma rota e não conhecem o campo);
 * - vazio/nulo → `null` (o atendente não liga pelo CRM);
 * - 2 a 6 dígitos → ramal, gravado como veio;
 * - telefone brasileiro com DDD → só dígitos, com 55 e o 9º dígito;
 * - qualquer outra coisa → `false`, e quem chama recusa com o motivo.
 *
 * Telefone sem DDD é recusado: o provedor chamaria outra pessoa a cada clique.
 */
export const aparelhoDoAtendente = (
  valor: unknown
): string | null | undefined | false => {
  if (valor === undefined) return undefined;
  const cru = String(valor ?? "").replace(/\D/g, "");
  if (!cru) return null;
  if (ehRamal(cru)) return cru;
  const normalizado = comNonoDigito(cru);
  return /^55\d{10,11}$/.test(normalizado) ? normalizado : false;
};

/**
 * O número do cliente, só dígitos, com 55 e o 9º dígito — o mesmo
 * `comNonoDigito` do ntfy, para o número discado ser o que o botão do celular
 * mostraria.
 */
export const numeroParaDiscagem = (numero: string): string =>
  comNonoDigito(numero);

/**
 * O número no formato de DISCAGEM NACIONAL: `0` + DDD + número
 * (`5511999999999` → `011999999999`). É o formato do exemplo da documentação
 * do click2call da Digital Vox, e o que um PABX brasileiro espera para sair
 * para a rede. Ramal passa intacto; número que não é brasileiro também.
 */
export const paraDiscagemNacional = (numero: string): string => {
  const d = String(numero || "").replace(/\D/g, "");
  if (ehRamal(d)) return d;
  if (/^55\d{10,11}$/.test(d)) return `0${d.slice(2)}`;
  return d;
};

/**
 * Os mesmos números nos dois lados? Compara pelos últimos 8 dígitos — o que
 * sobrevive a qualquer formato (com ou sem 55, com ou sem 0, com ou sem o 9).
 * Ramal compara inteiro.
 */
export const mesmoNumero = (a?: string | null, b?: string | null): boolean => {
  const x = String(a || "").replace(/\D/g, "");
  const y = String(b || "").replace(/\D/g, "");
  if (!x || !y) return false;
  if (ehRamal(x) || ehRamal(y)) return x === y;
  return x.slice(-8) === y.slice(-8);
};

/** Os estados da ligação, do CRM — cada provedor traduz os dele para estes. */
export type StatusDaLigacao =
  | "iniciando"
  | "chamando"
  | "atendida"
  | "encerrada"
  | "nao_atendida"
  | "falhou";

export const STATUS_FINAIS: StatusDaLigacao[] = [
  "encerrada",
  "nao_atendida",
  "falhou"
];

const ORDEM: Record<StatusDaLigacao, number> = {
  iniciando: 0,
  chamando: 1,
  atendida: 2,
  encerrada: 3,
  nao_atendida: 3,
  falhou: 3
};

export const ehFinal = (status: string): boolean =>
  (STATUS_FINAIS as string[]).includes(status);

/**
 * Aplica ou não o status novo: final é TERMINAL, e o resto só avança — a
 * mesma régua do `deveAplicarStatusDeSms`.
 */
export const deveAplicarStatusDaLigacao = (
  atual: string,
  novo: StatusDaLigacao
): boolean => {
  if (ehFinal(atual)) return false;
  const a = ORDEM[atual as StatusDaLigacao] ?? 0;
  return ORDEM[novo] > a;
};

/**
 * O que um resultado diz, reduzido ao que o CRM precisa. "atendida" quer
 * dizer que o CLIENTE atendeu.
 */
export type FaseDoAviso = "chamando" | "atendida" | "fim";

export const statusDaFase = (
  fase: FaseDoAviso,
  jaFoiAtendida: boolean
): StatusDaLigacao => {
  if (fase === "atendida") return "atendida";
  if (fase === "fim") return jaFoiAtendida ? "encerrada" : "nao_atendida";
  return "chamando";
};

/**
 * Data e hora no horário do BRASIL, separadas (`2026-09-29`, `14:03:05`) — o
 * formato dos filtros do NextBilling. O container roda em UTC: formatar pelo
 * relógio dele pediria uma janela três horas deslocada, e a ligação recém-
 * feita não viria.
 */
export const dataEHoraDoBrasil = (data: Date): { dia: string; hora: string } => {
  const d = new Date(data.getTime() - 3 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return {
    dia: `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`,
    hora: `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`
  };
};

/**
 * Lê `2026-09-29 14:03:05` (horário do Brasil, como o NextBilling devolve)
 * como instante. Ilegível → `null`, nunca a data de hoje.
 */
export const instanteDoBrasil = (texto?: string | null): Date | null => {
  const m = String(texto || "").match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/
  );
  if (!m) return null;
  const d = new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}-03:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/** Número do NextBilling: aceita "0,30000" e "0.30". Ilegível → null. */
export const numeroDoProvedor = (v: unknown): number | null => {
  if (v === undefined || v === null || v === "") return null;
  const t = String(v).trim();
  // Com vírgula, ela é a decimal e o ponto é milhar ("1.234,50").
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) ? n : null;
};

/** Duração legível para o marcador da conversa: "3min12", "45s". */
export const duracaoLegivel = (segundos?: number | null): string | null => {
  if (!segundos || segundos <= 0) return null;
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  if (!m) return `${s}s`;
  return `${m}min${String(s).padStart(2, "0")}`;
};
