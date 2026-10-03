import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import { reagirAEtiquetasDoAtendimento } from "../TicketServices/EtiquetaQuePausaAgenteService";

interface Request {
  tags: Tag[];
  ticketId: number;
  companyId?: number;
}

/**
 * Regrava as ETIQUETAS do atendimento — e só elas.
 *
 * ## As colunas do funil ficam de fora, nos dois sentidos
 *
 * Este serviço apagava TUDO e recriava a lista recebida, colunas do Kanban
 * incluídas. Como a posição do card no quadro É uma tag (`kanban=1`), o campo
 * de tags da tela do atendimento mexia no funil sem dizer: tirar do campo a
 * etiqueta que por acaso era a coluna — ou salvar com a lista montada antes de
 * alguém arrastar o card — tirava o lead da etapa. Do outro lado, escolher
 * ali uma coluna punha o card nela, e escolher duas o punha em duas raias ao
 * mesmo tempo.
 *
 * Etapa se muda arrastando o card, pela ação "Mover para coluna" ou pela API
 * do Kanban — caminhos que registram a movimentação na linha do tempo,
 * disparam as automações e devolvem a conversão. Um campo de etiquetas não faz
 * nada disso, então também não pode mover.
 *
 * Por isso as colunas atuais do card são PRESERVADAS e as que vierem na lista
 * são IGNORADAS. A tela também não as oferece mais, mas a regra mora aqui: a
 * rota é pública para qualquer cliente autenticado, e uma guarda que só existe
 * no navegador não é guarda.
 *
 * ## O ticket e as etiquetas têm de ser da empresa de quem pede
 *
 * O `ticketId` vem do corpo. Sem conferir, um usuário apagava as etiquetas do
 * atendimento de OUTRA empresa e gravava as que quisesse — o 404 só aparecia
 * depois, no controller, com o estrago feito.
 */
const SyncTags = async ({
  tags,
  ticketId,
  companyId
}: Request): Promise<Ticket | null> => {
  const ticket = await Ticket.findByPk(ticketId, { include: [Tag] });

  if (companyId !== undefined && (!ticket || ticket.companyId !== companyId)) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const colunas = await Tag.findAll({
    where: { companyId: ticket?.companyId, kanban: 1 },
    attributes: ["id"]
  });
  const idsDeColuna = new Set(colunas.map(c => c.id));

  let idsDaEmpresa: Set<number> | null = null;
  if (companyId !== undefined) {
    const daEmpresa = await Tag.findAll({
      where: { companyId, id: tags.map(t => t.id) },
      attributes: ["id"]
    });
    idsDaEmpresa = new Set(daEmpresa.map(t => Number(t.id)));
  }

  const tagList = tags
    .filter(t => !idsDeColuna.has(Number(t.id)))
    .filter(t => !idsDaEmpresa || idsDaEmpresa.has(Number(t.id)))
    .map(t => ({ tagId: t.id, ticketId }));

  // Etiquetas de ANTES, para saber o que entrou e o que saiu (a etiqueta que
  // pausa o agente reage às duas coisas).
  const antes = new Set(
    (ticket?.tags || [])
      .map(t => Number(t.id))
      .filter(id => !idsDeColuna.has(id))
  );
  const depois = new Set(tagList.map(t => Number(t.tagId)));

  await TicketTag.destroy({
    where: { ticketId, ...(idsDeColuna.size ? { tagId: { [Op.notIn]: [...idsDeColuna] } } : {}) }
  });
  await TicketTag.bulkCreate(tagList);

  // O `reload` estava sem `await`: quem recebia o ticket de volta podia ver a
  // lista de tags ANTERIOR. Passou a importar quando as abas começaram a se
  // decidir por tag — o socket levaria o estado velho.
  await ticket?.reload();

  if (ticket) {
    reagirAEtiquetasDoAtendimento({
      ticketId: Number(ticketId),
      companyId: ticket.companyId,
      adicionadas: [...depois].filter(id => !antes.has(id)),
      removidas: [...antes].filter(id => !depois.has(id))
    });
  }

  return ticket;
};

export default SyncTags;
