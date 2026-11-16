import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import Tag from "../../models/Tag";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import UpdateTicketService from "./UpdateTicketService";
import TravaDaRaiaAoFinalizarService from "./TravaDaRaiaAoFinalizarService";
import { logger } from "../../utils/logger";

/**
 * O agente de IA FINALIZA a conversa que ele mesmo resolveu (16/11/2026).
 *
 * POST /api/tickets/finalizar-ia  { number, motivo }  — token da CONEXÃO.
 *
 * ## Por quê
 *
 * Nada fechava a conversa que a IA resolveu sozinha: só a equipe, clicando, ou
 * o fechamento por inatividade (`expiresTicket`), ligado em 1 das 89 conexões.
 * Medido no dia: 35.027 atendimentos pendentes, sem dono e parados há mais de
 * 24 h, em 68 empresas (Salve meu Cell 6.338, Maxtec 4.345, Rapha Tech 888 —
 * "tem 931 mensagens na FixIA, ela resolveu, por que não finaliza?").
 *
 * Quem decide QUANDO é o agente (agendou, serviço que a loja não faz,
 * despedida depois de resolvido), e ele só chama depois de esperar o cliente
 * ficar quieto. Aqui ficam as travas que só o CRM enxerga — e na dúvida NÃO
 * fecha, porque fechar o que a equipe está tratando é o erro caro:
 *
 * - atendimento de OUTRA conexão: só o da conexão do token (cliente com dois
 *   números tem uma conversa por número);
 * - já encerrado: nada a fazer;
 * - com DONO (`userId`): é da equipe, mesmo parado;
 * - com etiqueta Suporte: o cliente espera a equipe (mesma regra do
 *   fechamento automático, 09/11);
 * - grupo;
 * - a empresa exige etapa antes de finalizar e o card está em "Em aberto"
 *   (`bloquearFinalizarEmAberto`): a IA não pula essa trava.
 *
 * Fecha SEM a mensagem de encerramento da conexão (a despedida foi da IA) e
 * sem pesquisa de satisfação (não há pessoa). O `ticket.closed` sai como em
 * qualquer encerramento, sem `userId`. Se o cliente voltar a escrever, o
 * atendimento reabre com a conversa inteira.
 */

export type MotivoNaoFinalizou =
  | "sem_contato"
  | "sem_atendimento"
  | "ja_fechado"
  | "com_dono"
  | "suporte"
  | "grupo"
  | "raia_em_aberto";

interface Request {
  whatsappId: number;
  number: string;
  motivo?: string;
}

export interface Resultado {
  finalizado: boolean;
  ticketId?: number;
  motivo?: MotivoNaoFinalizou;
}

const FinalizarPelaIaViaApiService = async ({
  whatsappId,
  number,
  motivo
}: Request): Promise<Resultado> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId, {
    attributes: ["id", "companyId"]
  });
  if (!whatsapp) return { finalizado: false, motivo: "sem_atendimento" };
  const { companyId } = whatsapp;

  const contact = await FindContactByNumber(number, companyId);
  if (!contact) return { finalizado: false, motivo: "sem_contato" };

  const ticket = await Ticket.findOne({
    where: { contactId: contact.id, companyId, whatsappId },
    order: [["id", "DESC"]]
  });
  if (!ticket) return { finalizado: false, motivo: "sem_atendimento" };

  const base = { ticketId: ticket.id };
  if (ticket.status === "closed") return { ...base, finalizado: false, motivo: "ja_fechado" };
  if (ticket.isGroup) return { ...base, finalizado: false, motivo: "grupo" };
  if (ticket.userId) return { ...base, finalizado: false, motivo: "com_dono" };

  const etiquetas = await TicketTag.findAll({
    where: { ticketId: ticket.id },
    include: [{ model: Tag, attributes: ["name"] }]
  });
  if (etiquetas.some(v => ehEtiquetaDeSuporte((v as any).tag?.name))) {
    return { ...base, finalizado: false, motivo: "suporte" };
  }

  if (await TravaDaRaiaAoFinalizarService({ companyId, ticketId: ticket.id })) {
    return { ...base, finalizado: false, motivo: "raia_em_aberto" };
  }

  await UpdateTicketService({
    ticketData: { status: "closed" },
    ticketId: ticket.id,
    companyId,
    actionOrigin: "ai",
    semMensagemDeEncerramento: true
  });

  logger.info(
    `[finalizar-ia] ticket ${ticket.id} (empresa ${companyId}) encerrado pela IA: ${String(motivo || "-").slice(0, 40)}`
  );
  return { ...base, finalizado: true };
};

export default FinalizarPelaIaViaApiService;
