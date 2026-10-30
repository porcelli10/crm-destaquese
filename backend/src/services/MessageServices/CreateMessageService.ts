import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import Whatsapp from "../../models/Whatsapp";
import { salaDeFila } from "../../libs/salasDeSocket";

export interface MessageData {
  id: string;
  ticketId: number;
  body: string;
  contactId?: number;
  fromMe?: boolean;
  read?: boolean;
  mediaType?: string;
  mediaUrl?: string;
  ack?: number;
  queueId?: number;
}
interface Request {
  messageData: MessageData;
  companyId: number;
}

const CreateMessageService = async ({
  messageData,
  companyId
}: Request): Promise<Message> => {
  await Message.upsert({ ...messageData, companyId });

  const message = await Message.findByPk(messageData.id, {
    include: [
      "contact",
      {
        model: Ticket,
        as: "ticket",
        include: [
          "contact",
          "queue",
          {
            model: Whatsapp,
            as: "whatsapp",
            // `channel` porque este payload é o que ATUALIZA o card na lista de
            // atendimentos, e o reducer de lá mescla o ticket que chega por cima
            // do que já estava. Sem o campo, a conexão que vem aqui substitui a
            // da listagem e leva o canal junto — a bolinha da janela de 24h
            // desaparecia do card na PRIMEIRA mensagem e só voltava no F5.
            // Campos sensíveis (token, session) continuam fora.
            attributes: ["id", "name", "channel"]
          },
          // As ETIQUETAS vão junto: as abas da lista de atendimentos se
          // separam por etiqueta (Aguardando × Suporte) e decidem pelo ticket
          // deste payload. Sem elas, toda aba lia "sem etiqueta": o card de
          // Suporte entrava também em Aguardando, e nas abas filtradas por
          // etiqueta ele não subia nem atualizava a prévia.
          {
            model: Tag,
            as: "tags",
            attributes: ["id", "name", "color", "kanban"]
          }
        ]
      },
      {
        model: Message,
        as: "quotedMsg",
        include: ["contact"]
      }
    ]
  });

  if (message.ticket.queueId !== null && message.queueId === null) {
    await message.update({ queueId: message.ticket.queueId });
  }

  if (!message) {
    throw new Error("ERR_CREATING_MESSAGE");
  }

  /*
   * Quem falou por último. É daqui que o card do Kanban sabe que o cliente
   * está sem resposta.
   *
   * **Este é o lugar porque é o gargalo único**: toda mensagem ao vivo, dos
   * cinco canais, nos dois sentidos, passa por aqui. Os ~20 pontos que gravam
   * `lastMessage` são cópias espalhadas por canal — mantendo o campo lá,
   * bastaria esquecer um para o badge mentir NAQUELE canal, calado.
   *
   * O histórico importado não passa por aqui (`GravarMensagemDoHistorico` e
   * o importador de CSV escrevem direto em `Message`), e é o certo: conversa
   * de meses atrás não deixa ninguém esperando resposta hoje.
   *
   * Só escreve quando MUDA — uma rajada de mensagens do cliente no mesmo
   * sentido não custa um UPDATE cada.
   *
   * `silent`: `updatedAt` é o que ordena a lista de atendimentos, e quem
   * o carimba é a gravação de `lastMessage` logo em seguida, que é o evento
   * de verdade. Um segundo toque aqui seria carona numa ordenação que já tem
   * dono.
   *
   * E NUNCA lança: anotar quem falou por último não pode custar a mensagem
   * que acabou de ser gravada.
   */
  const falouAgora = !!messageData.fromMe;
  if (message.ticket && message.ticket.lastMessageFromMe !== falouAgora) {
    try {
      await message.ticket.update(
        { lastMessageFromMe: falouAgora },
        { silent: true }
      );
    } catch (err) {
      logger.error(
        `[lastMessageFromMe] ticket ${message.ticketId}: ${err}`
      );
    }
  }

  const io = getIO();
  // A sala pessoal do dono garante a lista de quem atende, seja qual for a
  // fila: o `update` do ticket já ia para ela, a mensagem nova não ia.
  let destino = io.to(message.ticketId.toString());
  if (message.ticket.userId) destino = destino.to(`user-${message.ticket.userId}`);
  destino
    .to(`company-${companyId}-${message.ticket.status}`)
    .to(`company-${companyId}-notification`)
    .to(salaDeFila(message.ticket.companyId, message.ticket.queueId, message.ticket.status))
    .to(salaDeFila(message.ticket.companyId, message.ticket.queueId, "notification"))
    .emit(`company-${companyId}-appMessage`, {
      action: "create",
      message,
      ticket: message.ticket,
      contact: message.ticket.contact
    });

  return message;
};

export default CreateMessageService;
