/**
 * Regras puras de "ligar pelo CRM", sem nada de provedor. O que depende do
 * provedor (formato do aviso, da API) mora em `services/VoipServices` — ver
 * `provedorDeVoz.ts`.
 */
import { comNonoDigito } from "./avisoDeLigacao";

/**
 * O celular do atendente, como deve ser gravado.
 *
 * - `undefined` → não mexe no gravado (a tela de Perfil e a troca de foto
 *   salvam pela mesma rota e não conhecem o campo);
 * - vazio/nulo → `null` (o atendente fica sem celular);
 * - número brasileiro com DDD → só dígitos, com 55 e o 9º dígito;
 * - qualquer outra coisa → `false`, e quem chama recusa com o motivo.
 *
 * Só celular BRASILEIRO: é o aparelho da equipe da loja, e um número
 * estrangeiro aqui é quase sempre erro de digitação — que faria o provedor
 * chamar outra pessoa a cada clique.
 */
export const celularDoAtendente = (
  valor: unknown
): string | null | undefined | false => {
  if (valor === undefined) return undefined;
  const cru = String(valor ?? "").replace(/\D/g, "");
  if (!cru) return null;
  const normalizado = comNonoDigito(cru);
  return /^55\d{10,11}$/.test(normalizado) ? normalizado : false;
};

/**
 * O número do cliente para o provedor: só dígitos, com 55 e o 9º dígito. O
 * mesmo `comNonoDigito` do ntfy, para o número discado ser o mesmo que o botão
 * do celular mostraria.
 */
export const numeroParaDiscagem = (numero: string): string =>
  comNonoDigito(numero);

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
 * Aplica ou não o status novo.
 *
 * A mesma régua do `deveAplicarStatusDeSms`: final é TERMINAL, e o resto só
 * avança. Provedor reenvia aviso e os avisos chegam fora de ordem — um
 * "chamando" atrasado não pode desfazer "atendida".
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
 * O que um aviso de status diz, reduzido ao que o CRM precisa.
 *
 * "atendida" quer dizer que o CLIENTE atendeu — o atendente atender o próprio
 * celular ainda não é conversa com o cliente. Cada provedor traduz para isto.
 */
export type FaseDoAviso = "chamando" | "atendida" | "fim";

/** O status que uma fase produz, dado o que a ligação já viveu. */
export const statusDaFase = (
  fase: FaseDoAviso,
  jaFoiAtendida: boolean
): StatusDaLigacao => {
  if (fase === "atendida") return "atendida";
  if (fase === "fim") return jaFoiAtendida ? "encerrada" : "nao_atendida";
  return "chamando";
};

/** Duração legível para o marcador da conversa: "3min12", "45s". */
export const duracaoLegivel = (segundos?: number | null): string | null => {
  if (!segundos || segundos <= 0) return null;
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  if (!m) return `${s}s`;
  return `${m}min${String(s).padStart(2, "0")}`;
};
