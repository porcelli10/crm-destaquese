import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import Tag from "../../models/Tag";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import KanbanListService from "../TagServices/KanbanListService";
import { raiaDoFunil } from "../PipelineServices/ResolverPipelineService";
import { logger } from "../../utils/logger";

/** Configurações › Opções. Nasce DESLIGADA: ausente = não trava nada. */
export const CHAVE_DA_TRAVA_DA_RAIA = "bloquearFinalizarEmAberto";

export interface TravaDaRaia {
  /** O nome da raia no funil do card ("Em aberto", ou o que o funil deu). */
  raia: string;
  pipelineId: number;
  /** As colunas do funil do card, na ordem do quadro — para onde mover. */
  colunas: { id: number; name: string; color: string }[];
}

interface Request {
  companyId: number;
  ticketId: number | string;
}

/**
 * O atendimento pode ser finalizado, ou o card ainda está na raia "Em aberto"?
 *
 * A raia "Em aberto" é tratada como COLUNA: o card sem nenhuma etiqueta de
 * Kanban está nela (é o `lane0` do quadro), e é isso que a trava confere. Com
 * a opção ligada, o atendente tem de dizer em que etapa o card terminou antes
 * de finalizar — senão o funil fica com cards encerrados parados no começo,
 * e o relatório não sabe o que aconteceu com eles.
 *
 * Devolve `null` quando NÃO trava, e a lista de colunas quando trava, para a
 * tela oferecer o movimento ali mesmo.
 *
 * Não trava (devolve `null`):
 * - opção desligada (o padrão);
 * - grupo — não tem card no funil;
 * - atendimento já encerrado — não há o que finalizar;
 * - funil sem nenhuma coluna — não haveria para onde mover, e travar seria
 *   impedir de finalizar para sempre.
 *
 * **Na dúvida, NÃO trava.** Uma falha ao conferir não pode prender a fila
 * inteira; o preço é um card que fecha em "Em aberto", que se corrige
 * arrastando.
 */
const TravaDaRaiaAoFinalizarService = async ({
  companyId,
  ticketId
}: Request): Promise<TravaDaRaia | null> => {
  try {
    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_DA_TRAVA_DA_RAIA
    });
    if (setting?.value !== "enabled") return null;

    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "status", "isGroup", "pipelineId"]
    });
    if (!ticket || ticket.isGroup || ticket.status === "closed") return null;

    // Está em alguma coluna de Kanban? `required` no include: sem ele o JOIN
    // vira LEFT e qualquer etiqueta comum contaria como coluna.
    const naColuna = await TicketTag.findOne({
      where: { ticketId: ticket.id },
      include: [
        {
          model: Tag,
          required: true,
          attributes: ["id"],
          where: { kanban: 1, companyId }
        }
      ]
    });
    if (naColuna) return null;

    const raia = await raiaDoFunil(companyId, ticket.pipelineId);
    if (!raia) return null;

    const colunas = await KanbanListService({
      companyId,
      pipelineId: raia.pipelineId
    });
    if (!colunas.length) return null;

    return {
      raia: raia.nome,
      pipelineId: raia.pipelineId,
      colunas: colunas.map(c => ({ id: c.id, name: c.name, color: c.color }))
    };
  } catch (err) {
    logger.warn(
      `[TravaDaRaia] não consegui conferir o ticket ${ticketId} (empresa ${companyId}); finalização liberada: ${err}`
    );
    return null;
  }
};

export default TravaDaRaiaAoFinalizarService;
