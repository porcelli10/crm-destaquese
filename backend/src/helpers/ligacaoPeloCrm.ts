/**
 * Regras puras de "ligar pelo CRM" (Directcall). Quem fala com a rede é
 * `services/VoipServices/directcallApi`; quem grava é o serviço.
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
 * estrangeiro aqui é quase sempre erro de digitação — que faria a Directcall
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
 * O número do cliente no formato da Directcall: só dígitos, com 55
 * (`554130600300`). Passa pelo mesmo `comNonoDigito` do ntfy, para o número
 * discado ser o mesmo que o botão do celular mostraria.
 */
export const numeroParaDirectcall = (numero: string): string =>
  comNonoDigito(numero);

/**
 * Os estados da ligação, do CRM — a Directcall fala CREATED/ANSWERED/DESTROYED
 * por perna (a do atendente e a do cliente), e a tela precisa de uma palavra.
 */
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
 * avança. A Directcall pode reenviar e os avisos podem chegar fora de ordem —
 * um "chamando" atrasado não pode desfazer "atendida".
 */
export const deveAplicarStatusDaLigacao = (
  atual: string,
  novo: StatusDaLigacao
): boolean => {
  if (ehFinal(atual)) return false;
  const a = ORDEM[atual as StatusDaLigacao] ?? 0;
  return ORDEM[novo] > a;
};

/** O que um aviso de status diz, reduzido ao que o CRM precisa. */
export type FaseDoAviso = "chamando" | "atendida" | "fim";

const campo = (payload: any, ...nomes: string[]): string => {
  for (const n of nomes) {
    const v = payload?.[n];
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      return String(v).trim();
    }
  }
  return "";
};

/**
 * A fase de um aviso.
 *
 * A ligação tem duas pernas: a Directcall chama o ATENDENTE (origem) e, quando
 * ele atende, chama o CLIENTE (destino). Por isso "atendida" é a perna do
 * DESTINO atendida — o atendente atender o próprio celular ainda não é
 * conversa com o cliente. Qualquer perna destruída encerra a ligação.
 */
export const faseDoAviso = (payload: any): FaseDoAviso => {
  const origem = campo(payload, "origem-status", "origem_status").toUpperCase();
  const destino = campo(payload, "destino-status", "destino_status").toUpperCase();

  if (origem === "DESTROYED" || destino === "DESTROYED") return "fim";
  if (destino === "ANSWERED") return "atendida";
  return "chamando";
};

/**
 * O identificador da chamada no aviso.
 *
 * A resposta de `/voz/call` chama de `callerid`; o exemplo do callback mostra
 * `uuid-origem`. **Não foi confirmado com uma conta real que são o mesmo
 * valor** — por isso se aceitam os dois, e o serviço tem um segundo caminho
 * (origem + destino recentes) para quando nenhum casar.
 */
export const idDoAviso = (payload: any): string =>
  campo(payload, "callerid", "uuid-origem", "uuid_origem", "uuid");

export const numerosDoAviso = (
  payload: any
): { origem: string; destino: string } => ({
  origem: campo(payload, "origem").replace(/\D/g, ""),
  destino: campo(payload, "destino").replace(/\D/g, "")
});

/**
 * Data no formato do extrato da Directcall (`YmdHis`), no horário do BRASIL.
 *
 * O container roda em UTC. Formatar pelo relógio dele pediria ao extrato uma
 * janela três horas deslocada, e a ligação recém-feita não viria — a mesma
 * armadilha do `periodoDoRelatorio`.
 */
export const dataParaDirectcall = (data: Date): string => {
  const d = new Date(data.getTime() - 3 * 60 * 60 * 1000);
  const p = (n: number) => String(n).padStart(2, "0");
  return (
    `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}` +
    `${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`
  );
};

/** Duração legível para o marcador da conversa: "3min12", "45s". */
export const duracaoLegivel = (segundos?: number | null): string | null => {
  if (!segundos || segundos <= 0) return null;
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  if (!m) return `${s}s`;
  return `${m}min${String(s).padStart(2, "0")}`;
};
