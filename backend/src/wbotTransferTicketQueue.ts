import { Op } from "sequelize";
import TicketTraking from "./models/TicketTraking";
import { format } from "date-fns";
import moment from "moment";
import Ticket from "./models/Ticket";
import Whatsapp from "./models/Whatsapp";
import { logger } from "./utils/logger";
import EmitTicketUpdate from "./services/TicketServices/EmitTicketUpdate";


export const TransferTicketQueue = async (): Promise<void> => {

  //buscar os tickets que em pendentes e sem fila
  const tickets = await Ticket.findAll({
    where: {
      status: "pending",
      queueId: {
        [Op.is]: null
      },
    },

  });

  // varrer os tickets e verificar se algum deles está com o tempo estourado
  tickets.forEach(async ticket => {



    const wpp = await Whatsapp.findOne({
      where: {
        id: ticket.whatsappId
      }
    });

    if (!wpp || !wpp.timeToTransfer || !wpp.transferQueueId || wpp.timeToTransfer == 0) return;

    let dataLimite = new Date(ticket.updatedAt);
    dataLimite.setMinutes(dataLimite.getMinutes() + wpp.timeToTransfer);

    if (new Date() > dataLimite) {

      await ticket.update({

        queueId: wpp.transferQueueId,

      });

      const ticketTraking = await TicketTraking.findOne({
        where: {
          ticketId: ticket.id
        },
        order: [["createdAt", "DESC"]]
      });

      // Ticket sem traking fazia a promessa rejeitar DEPOIS de a fila já ter
      // sido trocada, e o aviso às telas nunca saía.
      if (ticketTraking) {
        await ticketTraking.update({
          queuedAt: moment().toDate(),
          queueId: wpp.transferQueueId,
        });
      }

      // As salas "pending"/"notification" cruas não existem: as reais levam a
      // empresa. Sem isto a transferência só aparecia depois de um F5.
      await EmitTicketUpdate(ticket.id, ticket.companyId);

      logger.info(`Transferencia de ticket automatica ticket id ${ticket.id} para a fila ${wpp.transferQueueId}`);

    }


  });


}
