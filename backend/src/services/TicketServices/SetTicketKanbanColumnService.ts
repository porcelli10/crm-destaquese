import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import EmitTicketUpdate from "./EmitTicketUpdate";
import SendTicketConversionService from "../MetaAdsServices/SendTicketConversionService";

interface Request {
  ticketId: number;
  /**
   * Coluna de destino (já validada como pertencente à empresa), ou **`null`
   * para tirar o card de qualquer coluna** — ele volta para "Em aberto", que é
   * a coluna padrão do quadro e não é uma tag: ela é justamente a ausência
   * delas.
   */
  tagId: number | null;
  companyId: number;
}

/**
 * Coloca o card (ticket) em UMA coluna do Kanban: remove as demais tags de
 * coluna, adiciona a de destino e avisa a interface em tempo real.
 *
 * É a implementação ÚNICA do "trocar de coluna" — a API externa
 * (MoveKanbanCardService), o fechamento automático por valor e a devolução
 * para a fila passam por aqui. Duas implementações divergiriam justamente no
 * que é silencioso: o card ficando em duas colunas ao mesmo tempo.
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

  let removidas = 0;
  if (otherColumnIds.length) {
    removidas = await TicketTag.destroy({
      where: { ticketId, tagId: { [Op.in]: otherColumnIds } }
    });
  }

  /*
   * Sem destino, o trabalho acabou: o card já saiu de todas as colunas e
   * "Em aberto" é a ausência de etiqueta, não uma etiqueta a acrescentar.
   *
   * `moved` aqui é "ele estava em alguma coluna e saiu" — devolver `true`
   * para um card que já estava em "Em aberto" faria quem chama avisar de uma
   * movimentação que não houve.
   *
   * O `SendTicketConversionService` fica de fora, e não por esquecimento:
   * SAIR de uma coluna nunca cria venda. Ele só envia o Purchase quando o
   * card está na coluna de fechamento COM valor, e revalida tudo no banco —
   * chamá-lo aqui seria uma consulta a mais para concluir que não há nada a
   * fazer.
   */
  if (tagId === null) {
    await EmitTicketUpdate(ticketId, companyId);
    return { moved: removidas > 0 };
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
