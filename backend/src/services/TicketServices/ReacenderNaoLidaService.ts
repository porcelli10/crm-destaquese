import { QueryTypes } from "sequelize";

import sequelize from "../../database";
import Ticket from "../../models/Ticket";
import { logger } from "../../utils/logger";
import { CHAVE_MINUTOS_NAO_LIDA, MINUTOS_SQL } from "../../helpers/naoLidaAposVisualizar";
import { contarNaoLidasDesdeNossaResposta } from "./MarcarComoNaoLidoService";
import EmitTicketUpdate from "./EmitTicketUpdate";

/**
 * "Visualizou e não respondeu": acende de novo o badge de não lida.
 *
 * Abrir a conversa zera `unreadMessages` e, se a última mensagem é do cliente,
 * carimba `viewedAt` (`SetTicketMessagesAsRead`). Passado o prazo da empresa
 * (padrão 10 min) sem resposta — de pessoa ou do agente de IA, que viram
 * `lastMessageFromMe = true` —, o contador volta com as mensagens do cliente
 * desde a última resposta nossa. Roda de minuto em minuto.
 *
 * - Só `open`/`pending`, fora de grupo.
 * - `viewedAt` volta a nulo: o badge acende UMA vez por visualização. Abrir de
 *   novo sem responder liga o relógio de novo.
 * - `silent`: não mexe em `updatedAt`, então o card não pula de posição.
 * - A gravação é condicional (`unreadMessages = 0` e o mesmo `viewedAt`): se
 *   alguém respondeu ou abriu de novo no meio, nada é sobrescrito.
 * - Nunca lança.
 */
const LOTE = 300;

export const SQL_DOS_CANDIDATOS = `SELECT t.id, t."companyId", t."viewedAt"
  FROM "Tickets" t
  LEFT JOIN "Settings" s
    ON s."companyId" = t."companyId" AND s.key = '${CHAVE_MINUTOS_NAO_LIDA}'
 WHERE t."viewedAt" IS NOT NULL
   AND t."unreadMessages" = 0
   AND t."lastMessageFromMe" = false
   AND t.status IN ('open', 'pending')
   AND t."isGroup" = false
   AND ${MINUTOS_SQL} > 0
   AND t."viewedAt" <= now() - make_interval(mins => ${MINUTOS_SQL})
 ORDER BY t."viewedAt"
 LIMIT ${LOTE}`;

const ReacenderNaoLidaService = async (): Promise<number> => {
  let reacesos = 0;
  try {
    const candidatos = await sequelize.query<{ id: number; companyId: number; viewedAt: Date }>(
      SQL_DOS_CANDIDATOS,
      { type: QueryTypes.SELECT }
    );

    for (const c of candidatos) {
      try {
        const naoLidas = await contarNaoLidasDesdeNossaResposta(c);
        const [afetados] = await Ticket.update(
          { unreadMessages: Math.max(naoLidas, 1), viewedAt: null },
          {
            where: {
              id: c.id,
              companyId: c.companyId,
              unreadMessages: 0,
              lastMessageFromMe: false,
              viewedAt: c.viewedAt
            },
            silent: true
          }
        );
        if (!afetados) continue;
        reacesos += 1;
        await EmitTicketUpdate(c.id, c.companyId);
      } catch (err) {
        logger.warn(`[nao-lida] ticket ${c.id}: ${(err as Error)?.message || err}`);
      }
    }

    if (reacesos) logger.info(`[nao-lida] ${reacesos} atendimento(s) voltaram a não lidos`);
  } catch (err) {
    logger.error(`[nao-lida] falha na rodada: ${(err as Error)?.message || err}`);
  }
  return reacesos;
};

export default ReacenderNaoLidaService;
