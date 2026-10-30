import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import UpdateTicketService from "./UpdateTicketService";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import NotificarSuporteService from "./NotificarSuporteService";
import EmitTicketUpdate from "./EmitTicketUpdate";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import { logger } from "../../utils/logger";

/** Cor da etiqueta Suporte quando ela nasce por aqui (a mesma do modelo de funil). */
export const COR_DA_ETIQUETA_DE_SUPORTE = "#F97316";

interface Request {
  ticketId: number;
  companyId: number;
  /** Quem mandou para o suporte (pessoa no painel). Nulo = sistema/agente. */
  actionUserId?: number | string | null;
  /**
   * Atendimento já ACEITO (`open`) fica com quem aceitou: nem etiqueta nem
   * volta para a fila. É o agente de IA (`/api/kanban/move` com "Suporte")
   * falando num atendimento que uma pessoa já pegou — antes isso o devolvia
   * para FixIA sem dono (210 vezes em 7 dias, 34 empresas; IBTECH ticket
   * 216721 duas vezes em 29/10). Só a API pede; etiqueta posta à mão vale.
   */
  manterAceito?: boolean;
}

interface Response {
  tag: Tag;
  /** `false` quando o atendimento JÁ estava no suporte. */
  entrou: boolean;
  /** `true` quando o atendimento estava aceito e ficou com a equipe. */
  mantidoComAEquipe?: boolean;
}

/**
 * A etiqueta "Suporte" da empresa. Cria se não existir (como etiqueta comum).
 *
 * Empresa ainda não migrada pode ter a Suporte como COLUNA (`kanban=1`); ela
 * vem primeiro na busca por nome e quem chama decide o que fazer. Com as duas
 * (coluna velha + etiqueta nova), prefere a etiqueta comum — é para ela que a
 * migração aponta.
 */
export const etiquetaDeSuporteDaEmpresa = async (
  companyId: number
): Promise<Tag> => {
  const todas = await Tag.findAll({
    where: { companyId },
    order: [
      ["kanban", "ASC"],
      ["id", "ASC"]
    ]
  });
  const existente = todas.find(t => ehEtiquetaDeSuporte(t.name));
  if (existente) return existente;

  return Tag.create({
    name: "Suporte",
    color: COR_DA_ETIQUETA_DE_SUPORTE,
    kanban: 0,
    companyId
  } as any);
};

/**
 * Manda o atendimento para o SUPORTE — a fila de quem precisa de gente.
 *
 * ## O que é o suporte desde 2026-10-17
 *
 * Só a **aba Suporte** da lista de atendimentos: `pending` + etiqueta
 * "Suporte". No Kanban **não há mais coluna Suporte**: o card fica na etapa
 * em que estava (Agendado, Orçamento enviado…) e mostra a etiqueta no corpo.
 * Decisão do Fabio em 2026-10-17, depois de a coluna virar depósito (1.907
 * cards `open` já aceitos, 42 fechados) e de cada arrastar pra fora dela
 * deixar o ticket `pending` com a IA pausada — ninguém respondia.
 *
 * Este serviço é o ÚNICO ponto de entrada no suporte: a API do agente
 * (`/api/kanban/move column:"Suporte"`), a etiqueta posta à mão na conversa
 * (`TicketTagController`/`SyncTags`) e a automação chegam aqui.
 *
 * ## O que faz
 *
 * 1. Garante a etiqueta (cria se a empresa não tem).
 * 2. Põe a etiqueta no ticket (idempotente).
 * 3. Ticket `open` volta para a fila (`pending`, sem dono) pelo
 *    `UpdateTicketService` com `paraFilaDeSuporte` — o mesmo caminho da antiga
 *    coluna: não dispara `ticket.returned`, então o agente de IA continua
 *    pausado (quem retoma é Finalizar, Retornar ou automação).
 * 4. Na ENTRADA: linha do tempo (`column_changed` para "Suporte", que é o que
 *    o relatório de espera no suporte lê), aviso ao painel
 *    (`NotificarSuporteService`), automações "ao entrar" penduradas na
 *    etiqueta, e o socket.
 *
 * ## Empresa ainda com a COLUNA Suporte
 *
 * Enquanto a migração não passa por ela, a etiqueta encontrada é `kanban=1` e
 * o caminho é o de sempre (`SetTicketKanbanColumnService`), que já faz tudo
 * isto para colunas. Assim o deploy do código não depende da migração.
 */
const EnviarParaSuporteService = async ({
  ticketId,
  companyId,
  actionUserId = null,
  manterAceito = false
}: Request): Promise<Response> => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "status", "userId"]
  });
  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const tag = await etiquetaDeSuporteDaEmpresa(companyId);

  if (manterAceito && ticket.status === "open") {
    logger.info(
      `[suporte] ticket ${ticketId} (empresa ${companyId}) está aceito pela equipe — não vai para o suporte`
    );
    return { tag, entrou: false, mantidoComAEquipe: true };
  }

  const autor = Number(actionUserId) || null;

  if (Number(tag.kanban) === 1) {
    const { moved } = await SetTicketKanbanColumnService({
      ticketId,
      tagId: tag.id,
      companyId,
      actionUserId: autor
    });
    return { tag, entrou: moved };
  }

  const [, criada] = await TicketTag.findOrCreate({
    where: { ticketId, tagId: tag.id },
    defaults: { ticketId, tagId: tag.id } as any
  });

  if (ticket.status === "open") {
    try {
      await UpdateTicketService({
        ticketData: { status: "pending", userId: null },
        ticketId,
        companyId,
        actionUserId: actionUserId != null ? String(actionUserId) : null,
        paraFilaDeSuporte: true
      });
    } catch (err: any) {
      logger.warn(
        `[suporte] ticket ${ticketId} ganhou a etiqueta mas nao voltou para a fila: ${err?.message}`
      );
    }
  }

  if (criada) {
    RegistrarEventoDoTicketService({
      ticketId,
      companyId,
      type: "column_changed",
      userId: autor,
      payload: {
        fromTagId: null,
        fromTagName: null,
        toTagId: tag.id,
        toTagName: tag.name,
        // Marca que foi a ETIQUETA, não uma coluna: o card não saiu da etapa.
        etiqueta: true
      }
    });
    NotificarSuporteService({ ticketId, companyId, actionUserId });
    RunEnterAutomationsService({
      ticketId,
      tagId: tag.id,
      companyId,
      event: "on_enter",
      actionUserId: autor
    });
    logger.info(
      `[suporte] ticket ${ticketId} enviado ao suporte (etiqueta ${tag.id}, empresa ${companyId}, status ${ticket.status})`
    );
  }

  await EmitTicketUpdate(ticketId, companyId);

  return { tag, entrou: criada };
};

export default EnviarParaSuporteService;
