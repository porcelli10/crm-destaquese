import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import User from "../../models/User";
import { logger } from "../../utils/logger";

/**
 * Avisa, com um popup no painel, as pessoas ESCOLHIDAS numa automação do
 * Kanban — sem atribuir o atendimento a ninguém.
 *
 * ## Por que não bastavam os dois avisos que já existiam
 *
 * | aviso | destinatário | quando |
 * |---|---|---|
 * | `NotificarAtribuicaoService` | quem RECEBEU o atendimento | atribuição |
 * | `NotificarSuporteService` | a empresa inteira | coluna "Suporte" |
 * | **este** | **quem a automação escolheu** | qualquer coluna |
 *
 * O primeiro é de carona na atribuição: para ter o popup era preciso passar o
 * card para alguém — e passar o card **pausa o agente de IA** (`ticket.assigned`)
 * e move o atendimento para a aba Equipe daquela pessoa. Quem só queria ser
 * avisado pagava por três efeitos que não pediu.
 *
 * O segundo é a fila de handoff, e é para a empresa toda por não haver um
 * "quem" — a coluna Suporte é exatamente a situação em que ninguém é dono.
 *
 * O caso que motivou (Ritech, 2026-08-31): a coluna **Aparelhos** avisava a
 * Evillyn porque tinha `assign_user` com o id dela; a coluna **Varejo** tinha
 * `assign_user` **sem ninguém escolhido** — não atribuía nem avisava, e o card
 * entrava calado. Numa empresa de 10 pessoas, "avisar todo mundo" viraria
 * ruído para quem não trata aquela coluna; daí a lista escolhida.
 *
 * ## Detalhes que não são preferência
 *
 * - **O `companyId` entra na BUSCA dos usuários, não numa conferência depois.**
 *   O payload leva o NOME DO CONTATO. Um id de outra empresa colado na
 *   automação mandaria o nome do cliente de um assinante para a tela de outro —
 *   e ninguém veria isso acontecer. É a mesma régua do `closeReasonId` e do
 *   `contactId` da cobrança.
 * - **Não tem interruptor por empresa**, ao contrário dos outros dois. Os dois
 *   nascem LIGADOS e o interruptor existe para desligar o que veio de graça;
 *   este só existe se alguém montou a ação, ou seja, já é opt-in. Um
 *   `assignmentAlert` desligado silenciando isto apagaria, calado, uma
 *   configuração explícita — e "ATRIBUIÇÃO DE ATENDIMENTO" não descreve um
 *   aviso de coluna.
 * - **Um `emit` por destinatário, na sala `user-<id>`.** Mandar para
 *   `company-<id>-mainchannel` e filtrar na tela entregaria o nome do contato
 *   ao navegador de quem não é destinatário — a tela esconderia, a rede não.
 * - **Lista vazia ou toda inválida é WARN, não silêncio.** É o defeito que a
 *   Varejo já teve: ação montada pela metade, nada acontecendo, e nenhum
 *   rastro de por quê.
 * - **NUNCA lança.** Roda no meio da fila de ações da automação, entre mandar
 *   template e mover card: um erro ao AVISAR não pode desfazer o que já
 *   aconteceu nem derrubar a ação seguinte.
 */

interface Request {
  ticketId: number;
  companyId: number;
  /** Quem deve ver o popup. Ids conferidos contra os usuários DESTA empresa. */
  userIds: (number | string)[];
  /** Texto próprio da automação; vazio cai no padrão montado pela tela. */
  mensagem?: string | null;
  /** Nome da coluna, para o texto padrão dizer de onde o card veio. */
  coluna?: string | null;
  /** Nome da automação, para o popup dizer quem o disparou. */
  automacao?: string | null;
  /** Quem moveu o card. Não é avisado do que acabou de fazer. */
  actionUserId?: number | string | null;
  /**
   * Alerta NO MEIO DA TELA, que exige fechar — em vez da faixa que some em 12
   * segundos. Decisão do Fabio em 2026-09-25, para o card que estoura o prazo
   * numa coluna: um SLA vencido não pode depender de a pessoa estar olhando o
   * canto da tela naquele instante.
   *
   * A faixa continua sendo o padrão, pelo motivo já escrito no componente: quem
   * recebe um aviso quase sempre está no meio de outra conversa, e um diálogo
   * central obriga a fechar antes de terminar a frase. Quem escolhe é quem
   * configura a ação.
   */
  central?: boolean;
  /** O prazo estourado, por extenso ("2 horas"), quando veio do gatilho de tempo. */
  prazo?: string | null;
}

/** Teto de destinatários: acima disso é lista, não aviso. */
const MAX_DESTINATARIOS = 20;

const AvisarNoPainelService = async ({
  ticketId,
  companyId,
  userIds,
  mensagem = null,
  coluna = null,
  automacao = null,
  actionUserId = null,
  central = false,
  prazo = null
}: Request): Promise<void> => {
  try {
    const pedidos = (Array.isArray(userIds) ? userIds : [])
      .map(id => Number(id))
      .filter(id => Number.isInteger(id) && id > 0);

    const unicos = Array.from(new Set(pedidos)).slice(0, MAX_DESTINATARIOS);

    if (!unicos.length) {
      logger.warn(
        `[avisoDePainel] automação "${automacao ??
          "?"}" não tem destinatário escolhido (ticket ${ticketId}, empresa ${companyId})`
      );
      return;
    }

    // O companyId vai no WHERE, e é isso que impede o nome do contato de sair
    // para a tela de outro assinante do CRM.
    const destinatarios = await User.findAll({
      where: { id: { [Op.in]: unicos }, companyId },
      attributes: ["id"]
    });

    if (!destinatarios.length) {
      logger.warn(
        `[avisoDePainel] nenhum dos usuários [${unicos.join(
          ", "
        )}] pertence à empresa ${companyId} (ticket ${ticketId})`
      );
      return;
    }

    /*
     * O ticket é recarregado aqui, e não recebido pronto de quem chamou —
     * mesma decisão do `NotificarSuporteService`. Quem executa as ações da
     * automação carrega o ticket por `ShowTicketService`, mas exigir que ele
     * garanta contato e conexão amarraria esta rotina ao formato do outro.
     */
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "uuid"],
      include: [
        { model: Contact, as: "contact", attributes: ["id", "name"] },
        { model: Whatsapp, as: "whatsapp", attributes: ["id", "name"] }
      ]
    });

    if (!ticket) return;

    const quemMoveu = actionUserId ? Number(actionUserId) : null;
    const payload = {
      ticketId: ticket.id,
      uuid: ticket.uuid,
      contactName: (ticket as any).contact?.name ?? null,
      connectionName: (ticket as any).whatsapp?.name ?? null,
      coluna: coluna || null,
      mensagem: (mensagem || "").trim() || null,
      automacao: automacao || null,
      movedBy: quemMoveu,
      central: central === true,
      prazo: prazo || null
    };

    const io = getIO();
    let enviados = 0;

    destinatarios.forEach(u => {
      // Quem moveu o card não é avisado do que acabou de fazer — a mesma regra
      // dos outros dois avisos.
      if (quemMoveu && Number(u.id) === quemMoveu) return;
      io.to(`user-${u.id}`).emit(`company-${companyId}-ticketNotice`, payload);
      enviados += 1;
    });

    logger.info(
      `[avisoDePainel] ticket ${ticketId} (empresa ${companyId}): aviso enviado a ${enviados} usuário(s) pela automação "${automacao ??
        "?"}"`
    );
  } catch (erro: any) {
    logger.warn(
      `[avisoDePainel] falhou no ticket ${ticketId} (empresa ${companyId}): ${erro?.message ||
        erro}`
    );
  }
};

export default AvisarNoPainelService;
