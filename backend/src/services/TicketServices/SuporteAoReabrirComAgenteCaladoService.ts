import { Op } from "sequelize";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { logger } from "../../utils/logger";

/**
 * O cliente volta a escrever num atendimento FECHADO e o agente de IA está
 * calado nele: o atendimento reabre direto no SUPORTE (2026-11-10).
 *
 * ## O buraco
 *
 * Reabrir põe o ticket em `pending` sem dono (`FindOrCreateTicketService`), e
 * `pending` sem etiqueta é a aba FixIA — a fila de quem o ROBÔ atende. Com o
 * agente pausado naquele contato, ninguém responde: a equipe não olha a FixIA
 * e o robô não fala. A conversa some dos dois lados.
 *
 * Caso RC Tech (empresa 52), 5511999524042, 09–10/11: o card foi para
 * "Orçamento enviado", cuja automação pausa o agente (02/11). O atendente
 * finalizou o ticket em 06/11 — a pausa da COLUNA não sai com o fechamento,
 * por desenho. O cliente respondeu ao aviso da Logística ("Olá", "?", "Bom
 * dia", o PDF da O.S.) por 22 horas sem resposta, até alguém achar a conversa
 * por acaso. No mesmo dia eram 16 leads da RC Tech assim, e a auditoria da
 * Smart Pro de 09/11 contou 41 em silêncio total pelo mesmo motivo.
 *
 * ## Como o CRM sabe que o agente está calado
 *
 * Pelas etiquetas do PRÓPRIO atendimento — elas sobrevivem ao fechamento,
 * porque reabrir reaproveita a mesma linha:
 *
 * - **"IA Pausada"**: o agente a põe ao ser pausado e a tira ao ser retomado.
 *   Se o fechamento o tivesse retomado, ela já teria saído. Ficou = o agente
 *   não vai responder.
 * - **coluna ou etiqueta com `manterAgentePausado`** (a régua do
 *   `AgenteTravadoPelaColunaService`): nenhuma porta de retomada passa.
 *
 * ## Suporte ou retomar o agente (revisto em 2026-11-12)
 *
 * Coluna/etiqueta com `manterAgentePausado` é uma ORDEM de manter o robô
 * calado: o fechamento não a desfaz (decisão de 13/10), então vai para o
 * Suporte, para uma PESSOA ver. Já a "IA Pausada" sozinha é CONSEQUÊNCIA de um
 * atendimento que acabou — o `ticket.closed` deveria ter soltado o agente e
 * algo falhou (evento perdido, pausa refeita depois). Para essa, o CRM avisa o
 * agente (`ticket.reopened`) e ele decide: solta e responde, ou manda o card
 * para o Suporte se a pausa dele também for por ordem. Sem webhook de agente
 * na conexão, o Suporte continua sendo a saída.
 *
 * ## Detalhes que não são preferência
 *
 * - **Só mensagem RECEBIDA.** Avisos que a loja manda (O.S., cobrança,
 *   template, campanha) também reabrem o ticket, com `unreadMessages = 0`; o
 *   chamador filtra por isso. Mandar um aviso nosso para o Suporte encheria a
 *   fila de conversa que ninguém precisa responder.
 * - **Só na REABERTURA.** Ticket já `pending`/`open` não passa por aqui: aberto
 *   tem dono, e pendente já está numa fila que alguém escolheu.
 * - **Na dúvida, NÃO manda** e nunca lança: está no caminho de toda mensagem
 *   recebida, e uma falha de banco não pode derrubar a gravação da mensagem.
 */

/** O nome da etiqueta que o agente de IA põe em si mesmo ao ser pausado. */
export const NOME_ETIQUETA_IA_PAUSADA = "ia pausada";

/** PURO: alguma destas etiquetas diz que o agente está calado no atendimento? */
export const etiquetasCalamOAgente = (
  etiquetas: Array<{ name?: string | null; manterAgentePausado?: boolean | null }>
): boolean =>
  etiquetas.some(
    e =>
      Boolean(e?.manterAgentePausado) ||
      String(e?.name ?? "")
        .trim()
        .toLowerCase() === NOME_ETIQUETA_IA_PAUSADA
  );

/** Como o agente de IA está neste atendimento, pelas etiquetas do próprio ticket. */
export interface EstadoDoAgente {
  /** Coluna/etiqueta com `manterAgentePausado`: nenhuma porta de retomada passa. */
  travadoPelaColuna: boolean;
  /** "IA Pausada": o agente se marcou pausado e nada o retomou. */
  iaPausada: boolean;
}

/** PURO: separa as duas razões de calar (a coluna é ORDEM; a "IA Pausada" é consequência). */
export const estadoPelasEtiquetas = (
  etiquetas: Array<{ name?: string | null; manterAgentePausado?: boolean | null }>
): EstadoDoAgente => ({
  travadoPelaColuna: etiquetas.some(e => Boolean(e?.manterAgentePausado)),
  iaPausada: etiquetas.some(
    e => String(e?.name ?? "").trim().toLowerCase() === NOME_ETIQUETA_IA_PAUSADA
  )
});

/** Estado do agente no atendimento. Nunca lança; na dúvida, nem travado nem pausado. */
export const estadoDoAgenteNoAtendimento = async (
  companyId: number,
  ticketId: number
): Promise<EstadoDoAgente> => {
  try {
    const linhas: any[] = await TicketTag.findAll({
      where: { ticketId },
      attributes: ["ticketId"],
      include: [
        {
          model: Tag,
          attributes: ["name", "manterAgentePausado"],
          required: true,
          where: {
            companyId,
            [Op.or]: [
              { manterAgentePausado: true },
              { name: { [Op.iLike]: NOME_ETIQUETA_IA_PAUSADA } }
            ]
          }
        }
      ]
    });
    return estadoPelasEtiquetas(linhas.map(l => l.tag ?? l.Tag ?? {}));
  } catch (erro: any) {
    logger.warn(
      `[suporte] não consegui conferir o agente no ticket ${ticketId} ` +
        `(empresa ${companyId}): ${erro?.message || erro}`
    );
    return { travadoPelaColuna: false, iaPausada: false };
  }
};

/** O agente de IA está calado neste atendimento? Nunca lança; na dúvida, não. */
export const agenteCaladoNoAtendimento = async (
  companyId: number,
  ticketId: number
): Promise<boolean> => {
  const e = await estadoDoAgenteNoAtendimento(companyId, ticketId);
  return e.travadoPelaColuna || e.iaPausada;
};

/**
 * Avisa o agente de IA que o CLIENTE reabriu o atendimento (`ticket.reopened`, 2026-11-12).
 * Devolve se algum destino recebeu. Nunca lança.
 */
export const avisarAgenteDaReabertura = async (
  companyId: number,
  ticketId: number
): Promise<boolean> => {
  try {
    const ticket: any = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "uuid", "whatsappId", "queueId"],
      include: [{ model: Contact, as: "contact", attributes: ["number", "name"] }]
    });
    if (!ticket?.contact?.number) return false;
    // Import tardio pelo mesmo motivo do EnviarParaSuporteService (ciclo de carga).
    const DispatchAutomationWebhook = (await import("./DispatchAutomationWebhook")).default;
    const { despachado } = await DispatchAutomationWebhook(
      companyId,
      {
        event: "ticket.reopened",
        number: ticket.contact.number,
        contactName: ticket.contact.name,
        ticketId: ticket.id,
        ticketUuid: ticket.uuid,
        queueId: ticket.queueId,
        userId: null,
        whatsappId: ticket.whatsappId,
        companyId
      },
      ticket.whatsappId
    );
    return despachado;
  } catch (erro: any) {
    logger.warn(
      `[reabertura] não avisei o agente do ticket ${ticketId} (empresa ${companyId}): ${erro?.message || erro}`
    );
    return false;
  }
};

/**
 * Atendimento recém-reaberto por mensagem do cliente (2026-11-12):
 *
 * - card em coluna/etiqueta que TRAVA o agente (`manterAgentePausado`) → Suporte,
 *   como antes: a pausa é ordem e o fechamento não a desfaz (decisão de 13/10);
 * - senão → avisa o agente (`ticket.reopened`). O agente solta a pausa de quem
 *   atendeu e responde; se a pausa dele for por ordem, ELE manda o card pro Suporte.
 *   Fecha o furo do `ticket.closed` perdido ou desfeito depois (iBtech 07/11: pausa
 *   de outubro, 4 dias calado; 8.164 leads assim na base em 12/11);
 * - sem destino de webhook e com "IA Pausada" → Suporte (ninguém mais vai soltar).
 *
 * Devolve se mandou para o Suporte. NUNCA rejeita.
 */
const SuporteAoReabrirComAgenteCaladoService = async (
  companyId: number,
  ticketId: number
): Promise<boolean> => {
  try {
    const estado = await estadoDoAgenteNoAtendimento(companyId, ticketId);
    if (!estado.travadoPelaColuna) {
      if (await avisarAgenteDaReabertura(companyId, ticketId)) {
        logger.info(
          `[reabertura] ticket ${ticketId} (empresa ${companyId}) reaberto pelo cliente — agente avisado`
        );
        return false;
      }
      if (!estado.iaPausada) return false;
    }

    // Import tardio: o EnviarParaSuporteService puxa o UpdateTicketService, e
    // este arquivo é carregado pelo FindOrCreateTicketService — no topo, o ciclo
    // faria um dos módulos nascer `undefined` conforme a ordem de carga.
    const EnviarParaSuporteService = (await import("./EnviarParaSuporteService"))
      .default;
    const { entrou } = await EnviarParaSuporteService({ ticketId, companyId });

    logger.info(
      `[suporte] ticket ${ticketId} (empresa ${companyId}) reaberto pelo cliente com o agente ` +
        `calado — ${entrou ? "enviado ao suporte" : "já estava no suporte"}`
    );
    return true;
  } catch (erro: any) {
    logger.warn(
      `[suporte] ticket ${ticketId} reaberto com o agente calado NÃO foi para o suporte ` +
        `(empresa ${companyId}): ${erro?.message || erro}`
    );
    return false;
  }
};

export default SuporteAoReabrirComAgenteCaladoService;
