import { Request, Response } from "express";

import {
  empresaDaChavePublica,
  registrarClique,
  limparPayload
} from "../services/LeadOriginServices/cliquesDeOrigem";
import { PADRAO_DO_CODIGO } from "../helpers/codigoDeOrigem";
import { logger } from "../utils/logger";

/**
 * O corpo, venha ele como JSON ou como texto da `sendBeacon`.
 *
 * Texto que não é JSON válido vira objeto vazio, nunca exceção: o pedido segue
 * e responde 204. Uma página de terceiro mandando lixo não pode produzir stack
 * trace no nosso log a cada visita.
 */
const corpoDoPedido = (bruto: any): any => {
  if (typeof bruto === "string") {
    try {
      return JSON.parse(bruto);
    } catch {
      return {};
    }
  }
  return bruto && typeof bruto === "object" ? bruto : {};
};

/**
 * A landing page avisando que alguém clicou no anúncio.
 *
 * Chamado pelo JavaScript da página do cliente, do navegador do visitante,
 * antes de mandá-lo para o WhatsApp. Sem login — quem chega aqui é um
 * desconhecido, e é isso mesmo.
 *
 * ## Responde 204 sempre que a chave é válida, inclusive quando ignora
 *
 * A página não tem o que fazer com um erro nosso: o link do WhatsApp precisa
 * abrir de qualquer jeito. Devolver 4xx só encheria o console do site do
 * cliente de vermelho por um rastreamento que falhou — e a origem já degrada
 * sozinha (o código chega sem significado e vira "campanha desconhecida").
 *
 * A exceção é a chave: chave errada é erro de instalação, e aí o silêncio
 * custaria dias de rastreamento perdido sem ninguém perceber.
 */
export const registrar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { chave } = req.params;

  // A empresa vem da CHAVE, nunca do corpo. É o que impede alguém de gravar
  // cliques dentro da empresa de outro — mesma regra do `state` assinado do
  // callback do Google e do Instagram.
  const companyId = await empresaDaChavePublica(chave);
  if (!companyId) {
    return res.status(404).json({ error: "ERR_LEAD_ORIGIN_KEY_NOT_FOUND" });
  }

  // A `sendBeacon` manda `text/plain`, então aqui o corpo pode chegar como
  // string em vez de objeto. Sem esta linha o clique viria vazio e toda
  // campanha viraria "desconhecida", sem erro em lugar nenhum.
  const corpo = corpoDoPedido(req.body);

  const codigo = String(corpo?.codigo || "").toLowerCase();

  // O mesmo padrão que reconhece o código dentro da mensagem. Aceitar aqui um
  // formato que o detector não reconhece depois gravaria cliques que nunca
  // seriam encontrados — falha silenciosa e do tipo que só aparece semanas
  // depois, no relatório vazio.
  if (!PADRAO_DO_CODIGO.test(`[g${codigo}]`)) {
    logger.warn(
      `[lead-origin] clique recusado na empresa ${companyId}: código fora do formato (${codigo.slice(
        0,
        24
      )})`
    );
    return res.status(204).send();
  }

  try {
    await registrarClique(companyId, codigo, limparPayload(corpo));
  } catch (err) {
    // Nunca derruba a página do cliente por causa disto.
    logger.error(`[lead-origin] falha ao registrar clique: ${err}`);
  }

  return res.status(204).send();
};
