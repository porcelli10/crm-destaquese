import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "./EmitTicketUpdate";
import SendTicketConversionService from "../MetaAdsServices/SendTicketConversionService";

interface Request {
  ticketId: number;
  /** tag/coluna de destino (já validada como pertencente à empresa) */
  tagId: number;
  companyId: number;
}

/**
 * Coloca o card (ticket) em UMA coluna do Kanban: remove as demais tags de
 * coluna, adiciona a de destino e avisa a interface em tempo real.
 *
 * É a implementação ÚNICA do "trocar de coluna" — a API externa
 * (MoveKanbanCardService) e o fechamento automático por valor passam por aqui.
 * Duas implementações divergiriam justamente no que é silencioso: o card
 * ficando em duas colunas ao mesmo tempo.
 *
 * NÃO dispara automações: quem chama decide, porque a regra é diferente em
 * cada caso (a API externa dispara sempre; o fechamento por valor só quando o
 * card realmente muda de coluna, para não repetir mensagem ao cliente).
 * `moved` diz se a coluna mudou de fato.
 */
const SetTicketKanbanColumnService = async ({
  ticketId,
  tagId,
  companyId
}: Request): Promise<{ moved: boolean }> => {
  const columns = await Tag.findAll({ where: { companyId, kanban: 1 } });
  const otherColumnIds = columns.map(c => c.id).filter(id => id !== tagId);

  if (otherColumnIds.length) {
    await TicketTag.destroy({
      where: { ticketId, tagId: { [Op.in]: otherColumnIds } }
    });
  }

  const already = await TicketTag.findOne({ where: { ticketId, tagId } });
  if (!already) {
    await TicketTag.create({ ticketId, tagId } as any);
  }

  // Atualiza Kanban e lista de atendimentos em tempo real.
  await EmitTicketUpdate(ticketId, companyId);

  // Devolve a venda à Meta se esta for a coluna de fechamento (o serviço
  // revalida tudo e deduplica; aqui não se decide nada). Best-effort e sem
  // await: falar com a Meta não pode segurar o arrastar do card.
  SendTicketConversionService({ ticketId, companyId });

  return { moved: !already };
};

export default SetTicketKanbanColumnService;
