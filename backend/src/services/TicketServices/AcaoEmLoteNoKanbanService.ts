import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import SetTicketStageService from "./SetTicketStageService";
import DeleteTicketService from "./DeleteTicketService";
import { getIO } from "../../libs/socket";
import { salaDeFila } from "../../libs/salasDeSocket";
import { logger } from "../../utils/logger";

export type AcaoEmLote = "mover" | "excluir";

interface Request {
  companyId: number;
  /** quem clicou; vai para a linha do tempo de cada card movido */
  actionUserId: number | null;
  acao: AcaoEmLote;
  ticketIds: unknown;
  /** coluna de destino no `mover`; `null` = raia padrão ("Em aberto") */
  tagId?: number | null;
}

export interface ResultadoDoLote {
  acao: AcaoEmLote;
  pedidos: number;
  ok: number;
  /** cards que nada tinham a fazer (já estavam na coluna) — contam como ok */
  semMudanca: number;
  falhas: { ticketId: number; motivo: string }[];
}

/** Acima disto deixa de ser "selecionei uns cards" e vira migração. */
export const TETO_POR_LOTE = 500;

/**
 * Mover ou excluir VÁRIOS cards do Kanban de uma vez.
 *
 * Não é uma segunda implementação de nada: cada card passa pelo MESMO
 * caminho do arrastar (`SetTicketStageService`, que carimba a linha do tempo,
 * dispara automação de entrada/saída e trata a raia padrão como `tagId`
 * nulo) e do excluir (`DeleteTicketService` + o mesmo socket do
 * `TicketController.remove`). Um `UPDATE ... WHERE id IN (...)` seria dez
 * vezes mais rápido e deixaria 300 cards sem linha do tempo, sem automação
 * e sem a tela de ninguém saber — exatamente a divergência que este projeto
 * evita em toda parte.
 *
 * ## Item a item, e uma falha não derruba o resto
 *
 * Quem seleciona 40 cards e vê "falhou" não sabe se foram 0 ou 40. O
 * resultado diz quantos foram, quantos já estavam lá e QUAIS falharam, com o
 * motivo — e a tela relata isso em vez de um "pronto!" que esconde metade.
 *
 * Em SÉRIE, não `Promise.all`: mover dispara automação de coluna (template,
 * webhook do agente) e emite socket para todo mundo com o quadro aberto.
 * Quarenta em paralelo seriam quarenta templates saindo no mesmo segundo e o
 * quadro de cada atendente redesenhando quarenta vezes de uma vez.
 *
 * ## O `companyId` é o que faz a lista de ids não ser um furo
 *
 * Os ids vêm do corpo. Todos são conferidos contra a empresa NUMA consulta
 * antes de qualquer escrita; id de outra empresa entra em `falhas` como "não
 * encontrado" — nem se move, nem se apaga, nem se revela que existe.
 */
const AcaoEmLoteNoKanbanService = async ({
  companyId,
  actionUserId,
  acao,
  ticketIds,
  tagId
}: Request): Promise<ResultadoDoLote> => {
  if (acao !== "mover" && acao !== "excluir") {
    throw new AppError("Ação inválida: use 'mover' ou 'excluir'", 400);
  }

  const ids = Array.from(
    new Set(
      (Array.isArray(ticketIds) ? ticketIds : [])
        .map(v => Number(v))
        .filter(n => Number.isInteger(n) && n > 0)
    )
  );
  if (!ids.length) {
    throw new AppError("Informe os cards (ticketIds)", 400);
  }
  if (ids.length > TETO_POR_LOTE) {
    throw new AppError(
      `No máximo ${TETO_POR_LOTE} cards por vez (recebidos ${ids.length})`,
      400
    );
  }

  // A coluna de destino é conferida UMA vez, antes de tocar em card nenhum:
  // errada, nenhum card se move — em vez de N falhas iguais.
  let destino: Tag | null = null;
  const destinoId = tagId === undefined || tagId === null ? null : Number(tagId);
  if (acao === "mover" && destinoId !== null) {
    destino = await Tag.findOne({
      where: { id: destinoId, companyId, kanban: 1 }
    });
    if (!destino) {
      throw new AppError("Coluna de destino não encontrada", 404);
    }
  }

  const daEmpresa = await Ticket.findAll({
    where: { id: { [Op.in]: ids }, companyId },
    attributes: ["id", "status", "queueId", "companyId"]
  });
  const porId = new Map(daEmpresa.map(t => [t.id, t]));

  const resultado: ResultadoDoLote = {
    acao,
    pedidos: ids.length,
    ok: 0,
    semMudanca: 0,
    falhas: []
  };

  for (const id of ids) {
    const ticket = porId.get(id);
    if (!ticket) {
      resultado.falhas.push({ ticketId: id, motivo: "Atendimento não encontrado" });
      continue;
    }

    try {
      if (acao === "mover") {
        const { moved } = await SetTicketStageService({
          ticketId: id,
          tagId: destinoId,
          companyId,
          actionUserId
        });
        if (moved) resultado.ok += 1;
        else resultado.semMudanca += 1;
      } else {
        await DeleteTicketService(String(id));
        resultado.ok += 1;
        avisarExclusao(ticket);
      }
    } catch (err) {
      const motivo =
        err instanceof AppError ? err.message : err?.message || "erro desconhecido";
      resultado.falhas.push({ ticketId: id, motivo });
      logger.warn(
        `[kanban-lote] empresa ${companyId}: ${acao} do ticket ${id} falhou — ${motivo}`
      );
    }
  }

  logger.info(
    `[kanban-lote] empresa ${companyId}: ${acao}${
      destino ? ` → "${destino.name}"` : acao === "mover" ? " → raia padrão" : ""
    } — ${resultado.ok} ok, ${resultado.semMudanca} sem mudança, ${
      resultado.falhas.length
    } falhas de ${ids.length} (usuário ${actionUserId ?? "?"})`
  );

  return resultado;
};

/**
 * O mesmo aviso que o `TicketController.remove` emite, para o card sumir da
 * lista e do quadro de quem está com a tela aberta. Best-effort: um script
 * sem socket não pode transformar uma exclusão feita em falha relatada.
 */
const avisarExclusao = (ticket: Ticket) => {
  try {
    const io = getIO();
    io.to(String(ticket.id))
      .to(`company-${ticket.companyId}-${ticket.status}`)
      .to(`company-${ticket.companyId}-notification`)
      .to(salaDeFila(ticket.companyId, ticket.queueId, ticket.status))
      .to(salaDeFila(ticket.companyId, ticket.queueId, "notification"))
      .emit(`company-${ticket.companyId}-ticket`, {
        action: "delete",
        ticketId: ticket.id
      });
  } catch (err) {
    logger.warn(`[kanban-lote] sem socket para avisar a exclusão do ticket ${ticket.id}`);
  }
};

export default AcaoEmLoteNoKanbanService;
