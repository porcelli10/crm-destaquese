import AppError from "../../errors/AppError";
import Queue from "../../models/Queue";
import User from "../../models/User";
import Whatsapp from "../../models/Whatsapp";

interface Request {
  companyId: number;
  whatsappId?: number | string | null;
  queueId?: number | string | null;
  userId?: number | string | null;
}

/**
 * Conexão, fila e atendente que chegam no CORPO do `PUT /tickets/:id` têm de
 * ser da empresa de quem pede.
 *
 * Sem isto um usuário gravava no próprio ticket o `whatsappId` de outra
 * empresa, e o envio seguinte (`Whatsapp.findByPk(ticket.whatsappId)`) saía
 * pelo número de outro cliente.
 *
 * Mora fora do `UpdateTicketService` de propósito: lá dentro o `catch` engole
 * o erro, e os chamadores internos (automações, cron) já montam os ids a
 * partir do próprio banco.
 */
const ValidarDestinoDoTicketService = async ({
  companyId,
  whatsappId,
  queueId,
  userId
}: Request): Promise<void> => {
  if (whatsappId) {
    const conexao = await Whatsapp.findOne({
      where: { id: whatsappId, companyId },
      attributes: ["id"]
    });
    if (!conexao) throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (queueId) {
    const fila = await Queue.findOne({
      where: { id: queueId, companyId },
      attributes: ["id"]
    });
    if (!fila) throw new AppError("ERR_QUEUE_NOT_FOUND", 404);
  }

  if (userId) {
    // O super em visita atende dentro da empresa visitada com o próprio id,
    // que pertence a outra empresa.
    const usuario = await User.findByPk(userId, {
      attributes: ["id", "companyId", "super"]
    });
    if (!usuario || (usuario.companyId !== companyId && !usuario.super)) {
      throw new AppError("ERR_NO_USER_FOUND", 404);
    }
  }
};

export default ValidarDestinoDoTicketService;
