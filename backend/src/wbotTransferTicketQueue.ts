import { Op } from "sequelize";
import TicketTraking from "./models/TicketTraking";
import moment from "moment";
import Ticket from "./models/Ticket";
import Whatsapp from "./models/Whatsapp";
import { logger } from "./utils/logger";
import EmitTicketUpdate from "./services/TicketServices/EmitTicketUpdate";

/*
 * Transfere para a fila configurada na conexão o atendimento pendente e sem
 * fila que passou do prazo (`timeToTransfer`, em minutos).
 *
 * Roda de minuto em minuto, e por isso a ordem das consultas importa. Até
 * 2026-10-22 ele carregava TODOS os pendentes sem fila do sistema (18.726
 * linhas inteiras) e disparava em paralelo um `Whatsapp.findOne` por ticket
 * — milhares de consultas disputando um pool de 20 conexões. O backend
 * inteiro parava ~10 s no começo de cada minuto, e toda mensagem que chegava
 * nesse intervalo levava esse tempo para aparecer no CRM. E nenhuma conexão
 * tinha a transferência configurada: o job travava tudo para não fazer nada.
 *
 * Agora as conexões com transferência vêm primeiro (quase sempre nenhuma, e
 * aí ele sai sem tocar em Tickets), o prazo é filtrado no banco e os tickets
 * são tratados em série.
 */
export const TransferTicketQueue = async (): Promise<void> => {
  const conexoes = await Whatsapp.findAll({
    attributes: ["id", "timeToTransfer", "transferQueueId"],
    where: {
      timeToTransfer: { [Op.gt]: 0 },
      transferQueueId: { [Op.ne]: null }
    }
  });

  if (!conexoes.length) return;

  for (const wpp of conexoes) {
    const limite = moment()
      .subtract(Number(wpp.timeToTransfer), "minutes")
      .toDate();

    const tickets = await Ticket.findAll({
      attributes: ["id", "companyId"],
      where: {
        status: "pending",
        queueId: { [Op.is]: null },
        whatsappId: wpp.id,
        updatedAt: { [Op.lt]: limite }
      }
    });

    for (const ticket of tickets) {
      try {
        await ticket.update({ queueId: wpp.transferQueueId });

        const ticketTraking = await TicketTraking.findOne({
          where: { ticketId: ticket.id },
          order: [["createdAt", "DESC"]]
        });

        // Ticket sem traking fazia a promessa rejeitar DEPOIS de a fila já ter
        // sido trocada, e o aviso às telas nunca saía.
        if (ticketTraking) {
          await ticketTraking.update({
            queuedAt: moment().toDate(),
            queueId: wpp.transferQueueId
          });
        }

        // As salas "pending"/"notification" cruas não existem: as reais levam a
        // empresa. Sem isto a transferência só aparecia depois de um F5.
        await EmitTicketUpdate(ticket.id, ticket.companyId);

        logger.info(
          `Transferencia de ticket automatica ticket id ${ticket.id} para a fila ${wpp.transferQueueId}`
        );
      } catch (err) {
        logger.error(
          `Falha na transferência automática do ticket ${ticket.id}: ${err}`
        );
      }
    }
  }
};
