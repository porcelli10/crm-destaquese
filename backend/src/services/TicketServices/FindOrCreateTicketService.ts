import { subHours } from "date-fns";
import { Op } from "sequelize";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import ShowTicketService from "./ShowTicketService";
import FindOrCreateATicketTrakingService from "./FindOrCreateATicketTrakingService";
import SuporteAoReabrirComAgenteCaladoService from "./SuporteAoReabrirComAgenteCaladoService";
import Setting from "../../models/Setting";
import Whatsapp from "../../models/Whatsapp";
import { pipelineDaConexao } from "../PipelineServices/ResolverPipelineService";

interface TicketData {
  status?: string;
  companyId?: number;
  unreadMessages?: number;
}

/**
 * Passe isto no lugar do número de não lidas quando a chamada é por uma
 * mensagem RECEBIDA: o contador do atendimento sobe 1.
 *
 * O parâmetro `unreadMessages` é um valor ABSOLUTO, gravado por cima. Os
 * canais oficial e uazapi passavam `1` fixo a cada mensagem, então o selo
 * nunca saía de 1 — cinco mensagens sem resposta apareciam como uma.
 */
export const SOMAR_UMA_NAO_LIDA = -1;

interface OpcoesDoFindOrCreate {
  /**
   * Envio da LOJA (agente de IA pela API) num atendimento finalizado: ele
   * continua `closed`. Sem isto o follow-up do agente, disparado depois do
   * tempo sem interação, reabria o ticket em `pending` e ele caía na FixIA
   * sem o cliente ter escrito nada (medido em 18/11: tickets 10441, 24971,
   * 25002, 223757). Finalizar já retomou o agente (`ticket.closed`); quando o
   * cliente responder, o webhook reabre normalmente e o agente atende.
   */
  manterFechado?: boolean;
}

const FindOrCreateTicketService = async (
  contact: Contact,
  whatsappId: number,
  unreadMessages: number,
  companyId: number,
  groupContact?: Contact,
  opcoes: OpcoesDoFindOrCreate = {}
): Promise<Ticket> => {
  /*
   * Se este atendimento NASCEU nesta chamada. Vai de volta como bandeira de
   * resposta (`setDataValue`), o mesmo recurso já usado para o `jaExistia` do
   * CreateTicketService, para o referral e para o próximo agendamento.
   *
   * Quem lê é a marcação de lead orgânico, nos webhooks: ela precisa agir uma
   * vez, na primeira mensagem, e não a cada mensagem recebida. Sem isto a
   * alternativa seria consultar o banco em TODA mensagem só para descobrir se
   * a etiqueta já está lá — o oposto da ordem de filtros que o detector de
   * origem documenta logo ao lado.
   */
  let nasceuAgora = false;

  const naoLidas = (atual?: number | null): number =>
    unreadMessages === SOMAR_UMA_NAO_LIDA
      ? (Number(atual) || 0) + 1
      : unreadMessages;

  let ticket = await Ticket.findOne({
    where: {
      status: {
        [Op.or]: ["open", "pending", "closed"]
      },
      contactId: groupContact ? groupContact.id : contact.id,
      companyId,
      whatsappId
    },
    order: [["id", "DESC"]]
  });

  if (ticket) {
    // `importedHistory: false` porque chegar aqui significa que uma mensagem
    // REAL caiu neste atendimento — a importação do histórico não passa por
    // este serviço, de propósito. Um ticket que nasceu da importação e voltou
    // a conversar é atendimento de verdade, e continuar marcado o deixaria
    // fora dos Relatórios e do Dashboard para sempre.
    await ticket.update({
      unreadMessages: naoLidas(ticket.unreadMessages),
      whatsappId,
      importedHistory: false
    });
  }

  // Ticket estava fechado e o cliente enviou mensagem novamente: reabre em
  // "pending" (aguardando), sem fila/atendente, e reinicia o tracking.
  //
  // O MOTIVO DE FINALIZAÇÃO sai junto, e não é detalhe: ele descreve um
  // encerramento que deixou de valer. Ficando na linha, um atendimento em
  // aberto passa a exibir "Cliente não respondeu" no card e no relatório, e
  // quando ele for fechado de novo — por outro motivo — o primeiro se perde
  // sem deixar rastro. Medido em 2026-08-20: três atendimentos estavam assim
  // no mesmo dia em que a lista de motivos entrou no ar.
  //
  // Os três campos juntos porque é uma fotografia só: o vínculo (`closeReasonId`),
  // o nome copiado no instante do fechamento (`closeReason`) e a observação de
  // quem fechou (`closeNote`). Limpar um e deixar os outros produziria uma
  // linha meio preenchida, que é pior do que qualquer um dos dois estados.
  if (ticket?.status === "closed" && !opcoes.manterFechado) {
    await ticket.update({
      status: "pending",
      queueId: null,
      userId: null,
      closeReasonId: null,
      closeReason: null,
      closeNote: null
    });
    await FindOrCreateATicketTrakingService({
      ticketId: ticket.id,
      companyId,
      whatsappId: ticket.whatsappId,
      userId: null
    });
    // Reaberto pelo CLIENTE (não lidas ≠ 0): avisa o agente de IA (`ticket.reopened`,
    // que solta a pausa de quem atendeu) ou, com coluna que trava o agente, manda
    // para o Suporte — `pending` sem etiqueta é a aba FixIA, onde ninguém
    // responderia. Avisos da loja (O.S., cobrança, template) chegam com 0 e não
    // entram. Sem await: o aviso ao agente é HTTP (até 15 s) e não pode segurar a
    // gravação da mensagem; o serviço nunca rejeita. Ver
    // SuporteAoReabrirComAgenteCaladoService (RC Tech 09–10/11, iBtech 07/11).
    if (unreadMessages !== 0 && !groupContact) {
      void SuporteAoReabrirComAgenteCaladoService(companyId, ticket.id);
    }
  }

  if (!ticket && groupContact) {
    ticket = await Ticket.findOne({
      where: {
        contactId: groupContact.id
      },
      order: [["updatedAt", "DESC"]]
    });

    if (ticket) {
      await ticket.update({
        status: "pending",
        userId: null,
        unreadMessages: naoLidas(ticket.unreadMessages),
        queueId: null,
        companyId
      });
      await FindOrCreateATicketTrakingService({
        ticketId: ticket.id,
        companyId,
        whatsappId: ticket.whatsappId,
        userId: ticket.userId
      });
    }
    const msgIsGroupBlock = await Setting.findOne({
      where: { key: "timeCreateNewTicket" }
    });

    const value = msgIsGroupBlock ? parseInt(msgIsGroupBlock.value, 10) : 7200;
  }

  if (!ticket && !groupContact) {
    ticket = await Ticket.findOne({
      where: {
        updatedAt: {
          [Op.between]: [+subHours(new Date(), 2), +new Date()]
        },
        contactId: contact.id,
        companyId,
        whatsappId
      },
      order: [["updatedAt", "DESC"]]
    });

    if (ticket) {
      await ticket.update({
        status: "pending",
        userId: null,
        unreadMessages: naoLidas(ticket.unreadMessages),
        queueId: null,
        companyId
      });
      await FindOrCreateATicketTrakingService({
        ticketId: ticket.id,
        companyId,
        whatsappId: ticket.whatsappId,
        userId: ticket.userId
      });
    }
  }

    const whatsapp = await Whatsapp.findOne({
    where: { id: whatsappId }
  });

  if (!ticket) {
    /*
     * Em qual funil o lead nasce.
     *
     * É a decisão que a Ritech precisava: ela tem Varejo e Atacado no mesmo
     * painel e havia transformado uma das conexões em COLUNA do quadro, por
     * não ter onde pôr. Agora a conexão diz o funil, e o card do cliente do
     * Atacado nasce no quadro do Atacado.
     *
     * Conexão sem escolha cai no funil padrão da empresa — que é como as 20
     * empresas de hoje continuam funcionando sem ninguém configurar nada.
     */
    const pipelineId = await pipelineDaConexao(companyId, whatsappId);

    ticket = await Ticket.create({
      contactId: groupContact ? groupContact.id : contact.id,
      status: "pending",
      isGroup: !!groupContact,
      unreadMessages: naoLidas(0),
      whatsappId,
      whatsapp,
      pipelineId,
      companyId
    });
    nasceuAgora = true;
    if (!groupContact) {
      // Lead novo vira cliente no GestãoClick, onde a loja pediu. Sem await e
      // carregado sob demanda: nunca rejeita e não segura a mensagem.
      import("../GestaoClickServices/GestaoClickClienteService")
        .then(m => m.cadastrarLeadNoGestaoClick(contact.id, companyId))
        .catch(() => undefined);
    }
    await FindOrCreateATicketTrakingService({
      ticketId: ticket.id,
      companyId,
      whatsappId,
      userId: ticket.userId
    });
  }

  ticket = await ShowTicketService(ticket.id, companyId);

  // Depois do ShowTicketService de propósito: ele devolve outro objeto, e a
  // bandeira posta antes se perderia no caminho.
  ticket.setDataValue("nasceuAgora" as any, nasceuAgora);

  return ticket;
};

export default FindOrCreateTicketService;
