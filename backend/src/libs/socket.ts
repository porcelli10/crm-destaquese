import { podeVerTodasAsConversas } from "../helpers/podeVerTodasAsConversas";
import { Server as SocketIO } from "socket.io";
import { Server } from "http";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import User from "../models/User";
import Queue from "../models/Queue";
import Ticket from "../models/Ticket";
import TicketParticipant from "../models/TicketParticipant";
import { verify } from "jsonwebtoken";
import { empresaEstaPausada } from "../helpers/empresaPausada";
import authConfig from "../config/auth";
import { CounterManager } from "./counter";
import { salaDeFila } from "./salasDeSocket";

let io: SocketIO;

export const initIO = (httpServer: Server): SocketIO => {
  io = new SocketIO(httpServer, {
    cors: {
      origin: "*",
      credentials: true,
      methods: ["GET", "POST", "OPTIONS"],
      allowedHeaders: ["Content-Type", "Authorization", "X-Requested-With"]
    },
    allowEIO3: true,
    transports: ['websocket', 'polling']
  });

  io.on("connection", async socket => {
    logger.info("Client Connected");
    const { token } = socket.handshake.query;
    let tokenData = null;
    try {
      tokenData = verify(token as string, authConfig.secret);
      logger.debug(tokenData, "io-onConnection: tokenData");
    } catch (error) {
      logger.warn(`[libs/socket.ts] Error decoding token: ${error?.message}`);
      socket.disconnect();
      return io;
    }
    const counters = new CounterManager();

    let user: User = null;
    let userId = tokenData.id;

    if (userId && userId !== "undefined" && userId !== "null") {
      user = await User.findByPk(userId, { include: [ Queue ] });
      if (user) {
        // Visita com edição: o token é do admin do cliente, mas quem está ali
        // é o super — não marcar o admin do cliente como online.
        if (!tokenData.visitaEdicao) {
          user.online = true;
          await user.save();
        }
      } else {
        logger.info(`onConnect: User ${userId} not found`);
        socket.disconnect();
        return io;
      }
    } else {
      logger.info("onConnect: Missing userId");
      socket.disconnect();
      return io;
    }

    /*
     * Visita de super-admin: o socket entra nas salas da empresa VISITADA, não
     * da dele. Só em memória e DEPOIS do `save()` acima — gravar mudaria a
     * empresa do usuário no banco.
     */
    if (tokenData.somenteLeitura && tokenData.companyId) {
      user.companyId = Number(tokenData.companyId);
    }

    if (
      !tokenData.somenteLeitura &&
      !tokenData.visitaEdicao &&
      (await empresaEstaPausada(user.companyId))
    ) {
      logger.info(`onConnect: empresa ${user.companyId} pausada, socket recusado`);
      socket.disconnect();
      return io;
    }

    socket.join(`company-${user.companyId}-mainchannel`);
    socket.join(`user-${user.id}`);

    socket.on("joinChatBox", async (ticketId: string) => {
      if (!ticketId || ticketId === "undefined") {
        return;
      }
      Ticket.findByPk(ticketId).then(
        async (ticket) => {
          // Participante do atendimento (2026-12-04) também entra: ele pode
          // escrever ao cliente, e sem a sala a conversa dele congela.
          const participa =
            !!ticket &&
            !!ticket.userId &&
            ticket.userId !== user.id &&
            !podeVerTodasAsConversas(user) &&
            (await TicketParticipant.count({
              where: { ticketId: ticket.id, userId: user.id }
            }).catch(() => 0)) > 0;
          /*
           * Ticket SEM DONO também entra, e isso faltava.
           *
           * Atendimento em espera tem `userId` nulo: o atendente comum via a
           * conversa (a API deixa ler), mas o join era recusado com "Invalid
           * attempt to join channel" — e a sala do ticket é justamente por
           * onde a mensagem nova chega. Resultado: a conversa aberta ficava
           * congelada até recarregar, inclusive a que ele estava respondendo
           * assim que aceitava.
           *
           * Ticket de OUTRO atendente continua recusado: isso é privacidade,
           * não tempo real.
           */
          if (ticket && ticket.companyId === user.companyId
            && (!ticket.userId || ticket.userId === user.id || podeVerTodasAsConversas(user) || participa)) {
            let c: number;
            if ((c = counters.incrementCounter(`ticket-${ticketId}`)) === 1) {
              socket.join(ticketId);
            }
            logger.debug(`joinChatbox[${c}]: Channel: ${ticketId} by user ${user.id}`)
          } else {
            logger.info(`Invalid attempt to join channel of ticket ${ticketId} by user ${user.id}`)
          }
        },
        (error) => {
          logger.error(error, `Error fetching ticket ${ticketId}`);
        }
      );
    });
    
    socket.on("leaveChatBox", async (ticketId: string) => {
      if (!ticketId || ticketId === "undefined") {
        return;
      }

      let c: number;
      // o último que sair apaga a luz

      if ((c = counters.decrementCounter(`ticket-${ticketId}`)) === 0) {
        socket.leave(ticketId);
      }
      logger.debug(`leaveChatbox[${c}]: Channel: ${ticketId} by user ${user.id}`)
    });

    socket.on("joinNotification", async () => {
      let c: number;
      if ((c = counters.incrementCounter("notification")) === 1) {
        if (podeVerTodasAsConversas(user)) {
          socket.join(`company-${user.companyId}-notification`);
        } else {
          user.queues.forEach((queue) => {
            logger.debug(`User ${user.id} of company ${user.companyId} joined queue ${queue.id} channel.`);
            socket.join(salaDeFila(user.companyId, queue.id, "notification"));
          });
          // Sem `allTicket`: a API já entrega ao atendente os atendimentos sem fila
          // (ListTicketsService, `queueId IS NULL`); exigir aqui deixava a lista dele
          // sem tempo real nenhum — só o F5 mostrava a mensagem nova.
          socket.join(salaDeFila(user.companyId, null, "notification"));

        }
      }
      logger.debug(`joinNotification[${c}]: User: ${user.id}`);
    });
    
    socket.on("leaveNotification", async () => {
      let c: number;
      if ((c = counters.decrementCounter("notification")) === 0) {
        if (podeVerTodasAsConversas(user)) {
          socket.leave(`company-${user.companyId}-notification`);
        } else {
          user.queues.forEach((queue) => {
            logger.debug(`User ${user.id} of company ${user.companyId} leaved queue ${queue.id} channel.`);
            socket.leave(salaDeFila(user.companyId, queue.id, "notification"));
          });
          // Sem `allTicket`: a API já entrega ao atendente os atendimentos sem fila
          // (ListTicketsService, `queueId IS NULL`); exigir aqui deixava a lista dele
          // sem tempo real nenhum — só o F5 mostrava a mensagem nova.
          socket.leave(salaDeFila(user.companyId, null, "notification"));
        }
      }
      logger.debug(`leaveNotification[${c}]: User: ${user.id}`);
    });
 
    /*
     * As salas de tempo real de CADA ABA da lista de atendimentos.
     *
     * Quem não é admin entra pelas FILAS, não pela empresa — é assim que ele
     * recebe só o que pode ver. Até 2026-08-19 isso valia apenas para
     * "pending": em "open" e "closed" o servidor respondia "cannot subscribe"
     * e a lista dele nunca mais se mexia. Aceitar um atendimento não movia o
     * card de aba, mensagem em conversa aberta não subia o card, e só um F5
     * mostrava a realidade.
     *
     * Os emissores já falavam com estas salas há tempos — `CreateMessageService`
     * e `UpdateTicketService` emitem para a sala da fila em todos os status.
     * Faltava alguém entrar nelas.
     *
     * A sala do atendimento SEM FILA vem de `salaDeFila` e carrega a empresa
     * (ver o porquê lá), e todo atendente entra nela: a API já lhe entrega esses
     * atendimentos. Na IBTECH é 100% dos casos.
     *
     * Ver na lista o que não é seu não é risco: o `shouldUpdateTicket` do
     * frontend ignora ticket de outro atendente quando não há "Todos", e o
     * backend continua sendo quem decide o que a API entrega.
     */
    socket.on("joinTickets", (status: string) => {
      if (counters.incrementCounter(`status-${status}`) === 1) {
        if (podeVerTodasAsConversas(user)) {
          logger.debug(`Admin ${user.id} of company ${user.companyId} joined ${status} tickets channel.`);
          socket.join(`company-${user.companyId}-${status}`);
        } else {
          user.queues.forEach((queue) => {
            logger.debug(`User ${user.id} of company ${user.companyId} joined queue ${queue.id} ${status} tickets channel.`);
            socket.join(salaDeFila(user.companyId, queue.id, status));
          });
          // Sem `allTicket`: a API já entrega ao atendente os atendimentos sem fila
          // (ListTicketsService, `queueId IS NULL`); exigir aqui deixava a lista dele
          // sem tempo real nenhum — só o F5 mostrava a mensagem nova.
          socket.join(salaDeFila(user.companyId, null, status));
        }
      }
    });
    
    // A saída espelha a entrada acima, status a status. Se as duas
    // discordarem, o socket fica numa sala que ninguém mais controla.
    socket.on("leaveTickets", (status: string) => {
      if (counters.decrementCounter(`status-${status}`) === 0) {
        if (podeVerTodasAsConversas(user)) {
          logger.debug(`Admin ${user.id} of company ${user.companyId} leaved ${status} tickets channel.`);
          socket.leave(`company-${user.companyId}-${status}`);
        } else {
          user.queues.forEach((queue) => {
            logger.debug(`User ${user.id} of company ${user.companyId} leaved queue ${queue.id} ${status} tickets channel.`);
            socket.leave(salaDeFila(user.companyId, queue.id, status));
          });
          // Sem `allTicket`: a API já entrega ao atendente os atendimentos sem fila
          // (ListTicketsService, `queueId IS NULL`); exigir aqui deixava a lista dele
          // sem tempo real nenhum — só o F5 mostrava a mensagem nova.
          socket.leave(salaDeFila(user.companyId, null, status));
        }
      }
    });
    
    socket.emit("ready");
  });
  return io;
};

export const getIO = (): SocketIO => {
  if (!io) {
    throw new AppError("Socket IO not initialized");
  }
  return io;
};
