import { cacheLayer } from "../libs/cache";
import { logger } from "../utils/logger";

/*
 * Envio pelo uazapi EM CURSO — fecha a corrida entre o eco e a gravação.
 *
 * `SendTextMessageUazapi`/`SendMediaMessageUazapi` chamam o uazapi e SÓ DEPOIS
 * gravam a Message com o id devolvido. O uazapi dispara o webhook do eco
 * (fromMe) quase junto com a resposta HTTP — muitas vezes ANTES da gravação. O
 * `HandleUazapiWebhook` não achava a Message, tratava o eco como resposta pelo
 * celular e o atendimento virava "aceito pelo celular" (ticket.accepted sem
 * atendente). Medido 10/11/2026 nos últimos 40 eventos: Total Tech 26/40,
 * L4 Smart 25/40, Buenos Marmo 6/26, Leo Cell 2/39 — e 0 em todos os do canal
 * oficial. O agente de IA já ignorava esse aceite; a tela do CRM, não.
 *
 * O envio marca a conversa ANTES de chamar o uazapi e desmarca depois de
 * gravar. O webhook que vê um fromMe ainda não gravado com a marca de pé espera
 * a gravação (até `ESPERA_MAX_MS`) antes de decidir. Resposta genuína pelo
 * celular só espera quando coincide com um envio nosso para o MESMO contato.
 *
 * Best-effort dos dois lados: Redis fora do ar = comportamento de antes.
 */

const TTL_S = 30;
export const ESPERA_MAX_MS = 10000;
const PASSO_MS = 300;

const chave = (whatsappId: number | string, number: string): string =>
  `uazapi:enviando:${whatsappId}:${String(number).replace(/\D/g, "")}`;

export const marcarEnvioUazapi = async (
  whatsappId: number | string,
  number: string
): Promise<void> => {
  try {
    await cacheLayer.set(chave(whatsappId, number), String(Date.now()), "EX", TTL_S);
  } catch (err) {
    logger.warn(`envioUazapiEmCurso: marcar falhou: ${err}`);
  }
};

export const desmarcarEnvioUazapi = async (
  whatsappId: number | string,
  number: string
): Promise<void> => {
  try {
    await cacheLayer.del(chave(whatsappId, number));
  } catch (err) {
    logger.warn(`envioUazapiEmCurso: desmarcar falhou: ${err}`);
  }
};

export const envioUazapiEmCurso = async (
  whatsappId: number | string,
  number: string
): Promise<boolean> => {
  try {
    return !!(await cacheLayer.get(chave(whatsappId, number)));
  } catch {
    return false;
  }
};

const dormir = (ms: number) => new Promise(r => setTimeout(r, ms));

/**
 * Espera a Message do eco aparecer enquanto houver envio em curso para o
 * contato. Devolve se ela foi achada. Sem envio em curso, decide na hora
 * (uma checagem só) — resposta pelo celular não paga espera.
 */
export const esperarGravacaoDoEco = async (
  existe: () => Promise<boolean>,
  emCurso: () => Promise<boolean>,
  opts: { maxMs?: number; passoMs?: number; dormir?: (ms: number) => Promise<unknown> } = {}
): Promise<boolean> => {
  const maxMs = opts.maxMs ?? ESPERA_MAX_MS;
  const passo = opts.passoMs ?? PASSO_MS;
  const esperar = opts.dormir ?? dormir;
  let gasto = 0;
  while (await emCurso()) {
    if (await existe()) return true;
    if (gasto >= maxMs) break;
    await esperar(passo);
    gasto += passo;
  }
  // A marca caiu (gravou e desmarcou) ou o prazo acabou: última checagem.
  return existe();
};
