import { getIO } from "../../libs/socket";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { logger } from "../../utils/logger";

/**
 * Avisa a EMPRESA INTEIRA quando um atendimento entra na coluna Suporte.
 *
 * ## Por que é para todos, e não para uma pessoa
 *
 * A coluna Suporte é a fila de handoff: é para lá que o agente de IA manda o
 * atendimento quando desiste e precisa de gente. **Ninguém é o dono ainda** —
 * é justamente essa a situação. O aviso de atribuição existente
 * (`NotificarAtribuicaoService`) vai para a sala `user-<id>` de quem recebeu;
 * aqui não há um "quem", então o destino é o canal da empresa.
 *
 * A dor que isso fecha, medida em 2026-08-25: **135 leads sem resposta humana
 * nenhuma, o pior esperando há 702 h (29 dias)**. O card entrava na coluna e
 * ficava lá até alguém abrir o Kanban por acaso.
 *
 * ## O que ele NÃO faz
 *
 * Não atribui o atendimento a ninguém e não muda status. Quem pegar clica em
 * Aceitar, que é o caminho de sempre — e é o Aceitar que tira o card da coluna
 * (desde 2026-08-21) e pausa o agente de IA.
 */

const CHAVE_DO_AVISO = "supportAlert";

interface Request {
  ticketId: number;
  companyId: number;
  /** Quem moveu o card. Não é avisado do que acabou de fazer. */
  actionUserId?: number | string | null;
}

const NotificarSuporteService = async ({
  ticketId,
  companyId,
  actionUserId = null
}: Request): Promise<void> => {
  try {
    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_DO_AVISO
    });

    /*
     * Ausente = LIGADO, e só o "disabled" explícito desliga — a mesma régua do
     * aviso de atribuição. O padrão útil é avisar: uma fila de handoff que
     * ninguém vê é a razão de este aviso existir.
     */
    if (setting?.value === "disabled") return;

    /*
     * O ticket é recarregado aqui, e não recebido pronto de quem chamou.
     *
     * `SetTicketKanbanColumnService` mexe em `TicketTags` e não carrega
     * contato nem conexão; pedir esses dados a ele obrigaria todos os
     * chamadores (arrastar o card, a API externa, o fechamento por valor) a
     * montar o mesmo include. Duas consultas baratas aqui valem mais que três
     * lugares lembrando de incluir o mesmo relacionamento.
     */
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "uuid", "status", "userId"],
      include: [
        { model: Contact, as: "contact", attributes: ["id", "name"] },
        { model: Whatsapp, as: "whatsapp", attributes: ["id", "name"] }
      ]
    });

    if (!ticket) return;

    /*
     * Evento PRÓPRIO e sala da empresa.
     *
     * `company-<id>-mainchannel` é onde todos os usuários logados daquela
     * empresa estão — é o mesmo canal que a foto do atendente e a carteira já
     * usam. Um evento próprio, e não mais um campo em
     * `company-<id>-ticket`: quatro telas escutam aquele e reagem a `action`,
     * e um campo novo ali faria todas elas terem de aprender a ignorá-lo.
     */
    getIO()
      .to(`company-${companyId}-mainchannel`)
      .emit(`company-${companyId}-ticketSupport`, {
        ticketId: ticket.id,
        uuid: ticket.uuid,
        contactName: (ticket as any).contact?.name ?? null,
        connectionName: (ticket as any).whatsapp?.name ?? null,
        // Quem moveu, para a tela dele não mostrar o próprio clique.
        movedBy: actionUserId ? Number(actionUserId) : null
      });
  } catch (erro: any) {
    /*
     * NUNCA lança. Ele roda no meio de arrastar um card e de a API externa
     * mover o atendimento: um erro ao AVISAR não pode desfazer o que
     * aconteceu. Falhando, sobra uma linha no log — o inverso trocaria um
     * aviso perdido por um card que não se move.
     */
    logger.warn(
      `[supportAlert] falhou no ticket ${ticketId} (empresa ${companyId}): ${
        erro?.message || erro
      }`
    );
  }
};

export default NotificarSuporteService;
