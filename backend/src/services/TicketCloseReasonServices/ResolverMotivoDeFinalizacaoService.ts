import AppError from "../../errors/AppError";
import TicketCloseReason from "../../models/TicketCloseReason";
import { motivoEhObrigatorio } from "./ListTicketCloseReasonsService";

// A observação é livre, e livre demais entope a coluna e a tela. 1000
// caracteres cobrem qualquer recado de atendente e ainda cabem no balão do
// relatório; o corte é silencioso de propósito — recusar a finalização por
// causa do tamanho de um comentário seria trocar um texto truncado por um
// atendimento preso.
export const LIMITE_DA_OBSERVACAO = 1000;

interface Request {
  companyId: number;
  closeReasonId?: number | string | null;
  closeNote?: string | null;
  // Quem fez a ação. Vazio = ninguém apertou botão nenhum: é o fechamento
  // automático por inatividade, o typebot, a avaliação, os scripts.
  actionUserId?: number | string | null;
}

export interface MotivoResolvido {
  closeReasonId: number | null;
  closeReason: string | null;
  closeNote: string | null;
}

/**
 * Decide o motivo com que o atendimento vai ser finalizado — e recusa a
 * finalização quando ele é exigido e não veio.
 *
 * ## A exigência só alcança quem apertou o botão
 *
 * `actionUserId` só existe no `PUT /tickets/:id` vindo do painel. O fechamento
 * automático por inatividade, o typebot, o webhook de automação e os scripts de
 * manutenção chamam o `UpdateTicketService` sem ele — e exigir motivo deles
 * derrubaria o job de limpeza da fila com um erro de validação a cada ticket.
 * Motivo é uma pergunta que só faz sentido para uma pessoa.
 *
 * ## O nome é COPIADO, não lido por join
 *
 * Mesma decisão de `TicketOrigins`: renomear ou desativar o motivo amanhã não
 * pode reescrever o que já foi fechado. O vínculo continua guardado para o
 * relatório agrupar e filtrar.
 */
const ResolverMotivoDeFinalizacaoService = async ({
  companyId,
  closeReasonId,
  closeNote,
  actionUserId
}: Request): Promise<MotivoResolvido> => {
  const observacao = (closeNote || "").trim().slice(0, LIMITE_DA_OBSERVACAO);
  const id = Number(closeReasonId);
  const temId = Number.isInteger(id) && id > 0;

  if (!temId) {
    // Sem pessoa por trás não há o que exigir: o fechamento automático não tem
    // a quem perguntar.
    if (actionUserId && (await motivoEhObrigatorio(companyId))) {
      throw new AppError("ERR_CLOSE_REASON_REQUIRED");
    }

    return {
      closeReasonId: null,
      closeReason: null,
      closeNote: observacao || null
    };
  }

  // A empresa entra na BUSCA, não numa checagem depois: sem ela um id solto
  // carimbaria no atendimento o motivo cadastrado por outro cliente do CRM.
  const reason = await TicketCloseReason.findOne({
    where: { id, companyId }
  });
  if (!reason) throw new AppError("ERR_CLOSE_REASON_NOT_FOUND", 404);

  // Desativado continua explicando o passado, mas não pode ser escolhido de
  // novo — senão o admin tira um motivo da lista e ele volta a aparecer.
  if (!reason.active) throw new AppError("ERR_CLOSE_REASON_INACTIVE");

  return {
    closeReasonId: reason.id,
    closeReason: reason.name,
    closeNote: observacao || null
  };
};

export default ResolverMotivoDeFinalizacaoService;
