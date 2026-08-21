import Ticket from "../../models/Ticket";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";

/**
 * Chave por empresa. **Ausente = ligado** — o aviso só existe para quem
 * RECEBEU o atendimento, então o padrão útil é avisar; quem não quiser
 * desliga em Configurações › Opções.
 */
export const CHAVE_DO_AVISO = "assignmentAlert";

interface Request {
  ticket: Ticket;
  companyId: number;
  /** Quem fez a ação, quando foi uma pessoa no painel. */
  actionUserId?: number | null;
  /** Nome da automação do Kanban, quando quem atribuiu foi ela. */
  automacao?: string | null;
  /** A automação pode silenciar o próprio aviso (caixa na ação). */
  ativo?: boolean;
}

/**
 * Avisa, com um popup no painel, o atendente que ACABOU de receber um
 * atendimento — seja por transferência manual, seja pela ação "Vincular
 * Responsável" de uma automação do Kanban.
 *
 * ## Por que o `update` do socket não bastava
 *
 * O `UpdateTicketService` já emitia `action: "update"` para a sala
 * `user-<id>` do novo dono, e é isso que faz o card aparecer na aba **Equipe**
 * dela. Só que aparecer numa lista não é ser avisada: quem está com outra
 * conversa aberta não olha a coluna da esquerda, e a notificação do CRM só
 * dispara na **próxima mensagem do cliente** (`NotificationsPopOver` escuta
 * `appMessage`, não a troca de dono). Na prática, o atendimento chegava calado
 * e ficava parado até alguém topar com ele.
 *
 * ## Detalhes que não são preferência
 *
 * - **Nunca avisa quem fez a ação.** Aceitar o próprio atendimento atribui o
 *   ticket a você mesmo; um popup ali seria o sistema anunciando o que a
 *   pessoa acabou de clicar.
 * - **Evento próprio, não um `ticket` a mais.** A lista de atendimentos escuta
 *   `company-<id>-ticket` e reage a `action`; um campo novo ali seria lido por
 *   quatro telas que não têm nada com isso. Este sai só para a sala
 *   `user-<id>` do destinatário — ninguém mais o recebe.
 * - **NUNCA lança.** Roda no fim de transferir, aceitar e arrastar card: um
 *   erro ao AVISAR não pode desfazer a atribuição que já aconteceu. Falhando,
 *   sobra uma linha no log.
 * - **Sem socket, a atribuição continua valendo.** Script de linha de comando
 *   não tem `getIO()` inicializado, e quem estiver com a tela aberta vê no F5.
 */
const NotificarAtribuicaoService = async ({
  ticket,
  companyId,
  actionUserId = null,
  automacao = null,
  ativo = true
}: Request): Promise<void> => {
  try {
    if (!ativo) return;

    const destinatario = ticket?.userId;
    if (!destinatario) return;

    // Quem fez a ação não é avisado do que acabou de fazer.
    if (actionUserId && Number(actionUserId) === Number(destinatario)) return;

    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_DO_AVISO
    });
    // Ausente = ligado. Só o "disabled" explícito desliga.
    if (setting?.value === "disabled") return;

    getIO()
      .to(`user-${destinatario}`)
      .emit(`company-${companyId}-ticketAssigned`, {
        ticketId: ticket.id,
        uuid: ticket.uuid,
        contactName: ticket.contact?.name ?? null,
        connectionName: ticket.whatsapp?.name ?? null,
        automacao: automacao || null
      });
  } catch (erro: any) {
    logger.warn(
      `[assignmentAlert] falhou no ticket ${ticket?.id} (empresa ${companyId}): ${
        erro?.message || erro
      }`
    );
  }
};

export default NotificarAtribuicaoService;
