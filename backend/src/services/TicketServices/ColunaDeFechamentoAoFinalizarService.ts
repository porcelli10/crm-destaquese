import Ticket from "../../models/Ticket";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import { colunaDeFechamentoDoCard } from "./MoverParaFechamentoAoGanharService";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { logger } from "../../utils/logger";

export interface ColunaDeFechamento {
  tagId: number;
  nome: string;
}

/**
 * A caixa "mover para a coluna de fechamento" é por empresa e NASCE DESLIGADA
 * (2026-11-19, decisão do Fábio). Ligada só onde o lojista quer escolher no
 * modal (hoje só a CB iPhones, empresa 42); desligada, a empresa volta ao
 * comportamento de antes da caixa (06/11): finalizar com motivo GANHO move o
 * card sozinho, sem caixa nenhuma — e a regra que a IBTECH depende continua
 * valendo. Esta mesma chave decide os dois lados: se a caixa aparece no modal
 * e se o `moverParaFechamento` que o cliente manda é honrado.
 */
export const CHAVE_DA_CAIXA_DE_FECHAMENTO = "caixaMoverFechamentoAoFinalizar";

export const caixaDeFechamentoAtiva = async (
  companyId: number
): Promise<boolean> => {
  const setting = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_DA_CAIXA_DE_FECHAMENTO
  });
  return setting?.value === "enabled";
};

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
    // Caixa desligada na empresa: nem oferece (o modal não a mostra, e a
    // empresa segue no comportamento pré-caixa). Primeiro, pra não pagar as
    // consultas de ticket/coluna à toa onde a opção está off.
    if (!(await caixaDeFechamentoAtiva(companyId))) return null;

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
