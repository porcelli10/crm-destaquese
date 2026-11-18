import Ticket from "../../models/Ticket";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import { colunaDeFechamentoDoCard } from "./MoverParaFechamentoAoGanharService";
import { logger } from "../../utils/logger";

export interface ColunaDeFechamento {
  tagId: number;
  nome: string;
}

interface Request {
  companyId: number;
  ticketId: number | string;
}

/**
 * Para qual coluna de fechamento o card IRIA, se quem finaliza marcar a caixa
 * do modal (2026-11-18). A mesma régua do mover ao ganhar: coluna principal do
 * funil, senão a primeira coluna de fechamento do quadro.
 *
 * Devolve `null` — e o modal não mostra a caixa — quando:
 * - o card JÁ está numa coluna de fechamento (não há o que mover);
 * - o funil não tem coluna de fechamento;
 * - grupo ou atendimento já encerrado.
 *
 * Nunca lança: na dúvida, a caixa simplesmente não aparece.
 */
const ColunaDeFechamentoAoFinalizarService = async ({
  companyId,
  ticketId
}: Request): Promise<ColunaDeFechamento | null> => {
  try {
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "status", "isGroup", "pipelineId"]
    });
    if (!ticket || ticket.isGroup || ticket.status === "closed") return null;

    if (await cardNaColunaDeFechamento(ticket.id, companyId)) return null;

    const tag = await colunaDeFechamentoDoCard(companyId, ticket.pipelineId);
    return tag ? { tagId: tag.id, nome: tag.name } : null;
  } catch (err) {
    logger.warn(
      `[fechamento] não consegui conferir a coluna de fechamento do ticket ${ticketId} (empresa ${companyId}): ${err}`
    );
    return null;
  }
};

export default ColunaDeFechamentoAoFinalizarService;
