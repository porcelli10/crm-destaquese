import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import SetTicketStageService from "./SetTicketStageService";
import EnviarParaSuporteService from "./EnviarParaSuporteService";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import { ehRaiaPadraoDoKanban } from "../../helpers/raiaPadraoDoKanban";
import { pipelineDaConexao } from "../PipelineServices/ResolverPipelineService";
import { logger } from "../../utils/logger";

interface Request {
  whatsappId: number;
  number?: string;
  ticketId?: number;
  /** nome da coluna (tag kanban) de destino */
  column?: string;
  /** id da tag/coluna de destino (alternativa ao nome) */
  tagId?: number;
}

/**
 * Move um card (ticket) para uma coluna do pipeline (tag kanban). Usado pela
 * API externa (autenticada pelo token da conexão). O card é localizado pelo
 * ticketId ou pelo número (atendimento ativo). Dispara as automações "ao
 * entrar" da coluna de destino.
 *
 * ## Por que tudo aqui loga
 *
 * Quem chama isto é um agente de IA, sem ninguém olhando. Até 2026-08-07 este
 * caminho era MUDO: nem sucesso, nem "coluna não existe", nem "número sem
 * contato" deixavam rastro. Quando o card não se movia, as quatro causas
 * possíveis — não chamou, número não bateu, coluna errada, já estava lá —
 * produziam exatamente o mesmo silêncio, e não havia como responder qual foi
 * sem reproduzir o caso à mão.
 *
 * Os warns repetem o VALOR recebido de propósito. "Coluna não encontrada"
 * sozinho não distingue `"suporte"` minúsculo de `"Suporte "` com espaço
 * sobrando — que é o erro que um agente de IA comete de verdade.
 */
const MoveKanbanCardService = async ({
  whatsappId,
  number,
  ticketId,
  column,
  tagId
}: Request) => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Não foi possível realizar a operação", 404);
  }
  const { companyId } = whatsapp;

  /*
   * "Em aberto" NÃO é etiqueta: é a raia padrão do quadro, onde fica o card
   * sem coluna. Quem lê o quadro manda esse nome — e até 2026-09-15 levava
   * "coluna não encontrada" para a primeira coluna que via. Aqui vira "tirar
   * o card do funil", pelo `SetTicketStageService({ tagId: null })`, a mesma
   * implementação do arrastar para a raia.
   */
  const paraRaiaPadrao = !tagId && ehRaiaPadraoDoKanban(column);

  /*
   * "Suporte" não é coluna desde 2026-10-17: é a etiqueta da aba Suporte, e o
   * card fica na etapa em que estava. Quem resolve é o
   * `EnviarParaSuporteService` (que também atende a empresa ainda não migrada,
   * seguindo pela coluna velha). A busca de coluna abaixo é pulada: sem isso o
   * fallback "qualquer tag com esse nome" mandaria a etiqueta comum ao
   * `SetTicketKanbanColumnService`, que tiraria o card de TODAS as colunas.
   */
  const paraSuporte = !tagId && !!column && ehEtiquetaDeSuporte(String(column));

  // Localiza a coluna (tag) de destino por id ou por nome.
  let targetTag: Tag | null = null;
  let homonimas: Tag[] = [];
  if (paraRaiaPadrao || paraSuporte) {
    targetTag = null;
  } else if (tagId) {
    targetTag = await Tag.findOne({ where: { id: tagId, companyId } });
  } else if (column) {
    /*
     * O MESMO nome pode existir em mais de um funil ("Suporte" no Principal e
     * "Suporte" na Roleta — cliente principal, 16/09/2026). Um `findOne` cego
     * pegava a do funil errado, e como o card ASSUME o funil da coluna de
     * destino (SetTicketKanbanColumnService), o lead sumia do quadro em que o
     * time trabalha: a API respondia "movido com sucesso", a aba Suporte da
     * conversa (que casa pelo nome) mostrava o card, e a coluna Suporte do
     * quadro Principal ficava vazia. Com nome repetido, o desempate fica para
     * DEPOIS de achar o card (abaixo), porque depende do funil dele.
     */
    homonimas = await Tag.findAll({
      where: { companyId, kanban: 1, name: { [Op.iLike]: String(column).trim() } },
      order: [["id", "ASC"]]
    });
    targetTag = homonimas[0] || null;
    // fallback: qualquer tag com esse nome
    if (!targetTag) {
      targetTag = await Tag.findOne({
        where: { companyId, name: { [Op.iLike]: String(column).trim() } }
      });
    }
  } else {
    logger.warn(
      `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): chamada sem "column" nem "tagId"`
    );
    throw new AppError("Informe a coluna (column) ou tagId de destino", 400);
  }

  if (!targetTag && !paraRaiaPadrao && !paraSuporte) {
    logger.warn(
      `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): coluna de destino não encontrada — recebido ${
        tagId ? `tagId=${tagId}` : `column="${column}"`
      }`
    );
    throw new AppError("Coluna de destino não encontrada", 404);
  }

  const nomeDoDestino = targetTag
    ? targetTag.name
    : paraSuporte
    ? "Suporte"
    : "Em aberto (raia padrão)";

  // Localiza o card (ticket).
  let ticket: Ticket | null = null;
  if (ticketId) {
    ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
  } else {
    if (!number) {
      logger.warn(
        `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): chamada sem "number" nem "ticketId" (destino "${nomeDoDestino}")`
      );
      throw new AppError("Informe o número ou o ticketId", 400);
    }
    // Busca tolerante ao 9º dígito (celular BR). NÃO cria contato: só localiza.
    const contact = await FindContactByNumber(number, companyId);
    if (!contact) {
      logger.warn(
        `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): nenhum contato para o número "${number}" — card não movido para "${nomeDoDestino}"`
      );
      throw new AppError("Contato não encontrado", 404);
    }
    ticket =
      (await Ticket.findOne({
        where: {
          contactId: contact.id,
          companyId,
          status: { [Op.or]: ["open", "pending"] }
        },
        order: [["id", "DESC"]]
      })) ||
      (await Ticket.findOne({
        where: { contactId: contact.id, companyId },
        order: [["id", "DESC"]]
      }));
  }

  if (!ticket) {
    logger.warn(
      `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): nenhum atendimento para ${
        ticketId ? `o ticket ${ticketId}` : `o número "${number}"`
      } — card não movido para "${nomeDoDestino}"`
    );
    throw new AppError("Nenhum atendimento encontrado para este card", 404);
  }

  if (paraSuporte) {
    const { tag, entrou, mantidoComAEquipe } = await EnviarParaSuporteService({
      ticketId: ticket.id,
      companyId,
      actionUserId: null,
      manterAceito: true
    });
    logger.info(
      mantidoComAEquipe
        ? `[kanban-api] conexão ${whatsappId}: ticket ${ticket.id} está aceito pela equipe — Suporte ignorado (empresa ${companyId})`
        : entrou
        ? `[kanban-api] conexão ${whatsappId} enviou o ticket ${ticket.id} ao Suporte (empresa ${companyId})`
        : `[kanban-api] conexão ${whatsappId}: ticket ${ticket.id} já estava no Suporte (empresa ${companyId})`
    );
    return { ticket, column: tag };
  }

  if (targetTag && homonimas.length > 1) {
    // Desempate do nome repetido, nesta ordem: o funil em que o card JÁ está;
    // o funil da conexão que chamou (onde o lead nasceu); a mais antiga (id
    // menor — a coluna original, não a criada num teste).
    const funilDoCard = ticket.pipelineId || null;
    const preferido = funilDoCard || (await pipelineDaConexao(companyId, whatsappId));
    targetTag = (preferido && homonimas.find(t => t.pipelineId === preferido)) || homonimas[0];
    logger.info(
      `[kanban-api] conexão ${whatsappId} (empresa ${companyId}): coluna "${String(column).trim()}" existe em ${homonimas.length} funis — usando tag ${targetTag.id} (funil ${targetTag.pipelineId})`
    );
  }

  if (!targetTag) {
    // Sair do funil: tira das colunas, carimba a linha do tempo, dispara a
    // automação de SAÍDA da coluna de origem e solta o agente se a coluna o
    // segurava. Não há "ao entrar" — a raia não é coluna.
    const { moved } = await SetTicketStageService({
      ticketId: ticket.id,
      tagId: null,
      companyId,
      via: "api"
    });
    logger.info(
      moved
        ? `[kanban-api] conexão ${whatsappId} tirou o ticket ${ticket.id} do funil (raia padrão, empresa ${companyId})`
        : `[kanban-api] conexão ${whatsappId}: ticket ${ticket.id} já estava na raia padrão (empresa ${companyId})`
    );
    return { ticket, column: null };
  }

  // Remove o card das outras colunas (tags kanban) e adiciona na coluna destino
  // (também emite a atualização em tempo real).
  const { moved } = await SetTicketKanbanColumnService({
    ticketId: ticket.id,
    tagId: targetTag.id,
    companyId,
    via: "api"
  });

  // `moved` separa "mudou de coluna" de "já estava lá". Sem essa distinção,
  // um agente chamando em laço pareceria estar trabalhando.
  logger.info(
    moved
      ? `[kanban-api] conexão ${whatsappId} moveu o ticket ${ticket.id} → "${targetTag.name}" (empresa ${companyId})`
      : `[kanban-api] conexão ${whatsappId}: ticket ${ticket.id} já estava em "${targetTag.name}" (empresa ${companyId})`
  );

  // Dispara automações "ao entrar" da coluna destino (best-effort).
  RunEnterAutomationsService({
    ticketId: ticket.id,
    tagId: targetTag.id,
    companyId,
    event: "on_enter"
  });

  return { ticket, column: targetTag };
};

export default MoveKanbanCardService;
