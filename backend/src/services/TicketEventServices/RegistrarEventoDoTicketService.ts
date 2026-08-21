import TicketEvent, {
  TipoDeEventoDoTicket
} from "../../models/TicketEvent";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";

interface Request {
  ticketId: number;
  companyId: number;
  type: TipoDeEventoDoTicket;
  /** Quem fez. Ausente = não houve pessoa (automação, API externa, job). */
  userId?: number | null;
  /** Fotografia do acontecimento — nomes copiados, nunca lidos por join. */
  payload?: Record<string, any>;
}

/**
 * Grava um acontecimento na linha do tempo do atendimento e avisa a conversa
 * aberta.
 *
 * **É a implementação única de escrita.** Quem decide QUE um evento aconteceu
 * continua sendo quem executa a ação — o `UpdateTicketService` para os eventos
 * de atendimento, o `SetTicketKanbanColumnService` para a troca de coluna —,
 * mas o registro em si passa por aqui. Com duas escritas, uma emitiria socket
 * e a outra não, e a diferença apareceria como "a movimentação só aparece
 * depois do F5".
 *
 * **Nunca lança.** Ele é chamado no meio de transferir, finalizar e arrastar
 * card: um erro ao anotar o que aconteceu não pode desfazer o que aconteceu.
 * Falhando, o atendimento anda e sobra uma linha no log — o inverso seria
 * trocar um registro perdido por um botão que não funciona.
 */
const RegistrarEventoDoTicketService = async ({
  ticketId,
  companyId,
  type,
  userId,
  payload
}: Request): Promise<TicketEvent | null> => {
  try {
    const evento = await TicketEvent.create({
      ticketId,
      companyId,
      type,
      // `undefined` viraria uma coluna sem valor; nulo é o que o banco entende
      // como "não houve pessoa", que é uma afirmação legítima aqui.
      userId: userId ?? null,
      payload: payload ?? null
    } as any);

    // Recarrega com o autor: a conversa mostra o NOME de quem fez, e o create
    // devolve só o id.
    const completo = await TicketEvent.findByPk(evento.id, {
      include: ["user"]
    });

    try {
      const io = getIO();
      io.to(`${ticketId}`)
        .to(`company-${companyId}-ticketEvent`)
        .emit(`company-${companyId}-ticketEvent`, {
          action: "create",
          event: completo ?? evento
        });
    } catch (err: any) {
      // Script de linha de comando não tem socket.io inicializado, e a
      // gravação vale do mesmo jeito — quem estiver com a tela aberta vê no F5.
      logger.debug(
        `[evento do ticket] sem socket para o evento ${type} do ticket ${ticketId}: ${err?.message}`
      );
    }

    return completo ?? evento;
  } catch (err: any) {
    logger.warn(
      `[evento do ticket] nao registrei "${type}" no ticket ${ticketId}: ${err?.message}`
    );
    return null;
  }
};

export default RegistrarEventoDoTicketService;
