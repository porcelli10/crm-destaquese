import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import TicketParticipant from "../../models/TicketParticipant";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import AvisarNoPainelService from "./AvisarNoPainelService";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import {
  CHAVE_PARTICIPANTES,
  ligado,
  MAX_PARTICIPANTES,
  podeAdicionarParticipante,
  podeRemoverParticipante
} from "../../helpers/colaboracaoNoAtendimento";

/**
 * Participantes do atendimento (2026-12-04). Ver a migration
 * `20261204120000-create-ticket-participants`.
 *
 * O dono não muda, o status não muda e o agente de IA não é avisado: é
 * diferente do Transferir. Fica registrado na linha do tempo.
 */

export const participantesLigado = async (companyId: number): Promise<boolean> => {
  const s = await ListSettingsServiceOne({ companyId, key: CHAVE_PARTICIPANTES });
  return ligado(s?.value);
};

export {
  ehParticipante,
  idsDosParticipantes,
  ticketsEmQueParticipa
} from "./EhParticipanteDoTicket";

export const listarParticipantes = async (ticketId: number, companyId: number) => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id"]
  });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  return TicketParticipant.findAll({
    where: { ticketId },
    attributes: ["id", "userId", "createdAt"],
    include: [
      { model: User, as: "user", attributes: ["id", "name", "profilePicUrl"] },
      { model: User, as: "addedBy", attributes: ["id", "name"] }
    ],
    order: [["createdAt", "ASC"]]
  });
};

interface QuemPede {
  id: number;
  profile: string;
  veTodas: boolean;
}

const avisarTela = (ticketId: number, companyId: number, userIds: number[]) => {
  try {
    const io = getIO();
    const payload = { action: "update", ticketId };
    io.to(`${ticketId}`).emit(`company-${companyId}-ticketParticipant`, payload);
    userIds.forEach(id =>
      io.to(`user-${id}`).emit(`company-${companyId}-ticketParticipant`, payload)
    );
  } catch (err: any) {
    logger.debug(`[participantes] sem socket: ${err?.message}`);
  }
};

export const adicionarParticipante = async ({
  ticketId,
  companyId,
  userId,
  quem
}: {
  ticketId: number;
  companyId: number;
  userId: number;
  quem: QuemPede;
}) => {
  if (!(await participantesLigado(companyId))) {
    throw new AppError("Participantes no atendimento está desligado nesta empresa.", 403);
  }

  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "userId"]
  });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  if (
    !podeAdicionarParticipante(ticket.userId, {
      usuarioId: quem.id,
      perfil: quem.profile,
      veTodas: quem.veTodas
    })
  ) {
    throw new AppError("Só quem atende ou um administrador adiciona participantes.", 403);
  }

  // O companyId vai na BUSCA: um id solto não traz gente de outra empresa.
  const usuario = await User.findOne({
    where: { id: userId, companyId },
    attributes: ["id", "name"]
  });
  if (!usuario) throw new AppError("Usuário não encontrado nesta empresa.", 404);

  if (Number(ticket.userId) === Number(userId)) {
    throw new AppError("Esta pessoa já é quem atende este atendimento.", 400);
  }

  const existente = await TicketParticipant.findOne({ where: { ticketId, userId } });
  if (existente) return { participante: existente, jaEra: true };

  const total = await TicketParticipant.count({ where: { ticketId } });
  if (total >= MAX_PARTICIPANTES) {
    throw new AppError(`No máximo ${MAX_PARTICIPANTES} participantes por atendimento.`, 400);
  }

  let participante: TicketParticipant;
  try {
    participante = await TicketParticipant.create({
      ticketId,
      userId,
      companyId,
      addedById: quem.id
    } as any);
  } catch (err: any) {
    // Dois cliques ao mesmo tempo: o índice único segura o segundo.
    const ja = await TicketParticipant.findOne({ where: { ticketId, userId } });
    if (ja) return { participante: ja, jaEra: true };
    throw err;
  }

  const autor = await User.findByPk(quem.id, { attributes: ["name"] });

  await RegistrarEventoDoTicketService({
    ticketId,
    companyId,
    type: "participant_added",
    userId: quem.id,
    payload: { participantId: userId, participantName: usuario.name }
  });

  await AvisarNoPainelService({
    ticketId,
    companyId,
    userIds: [userId],
    mensagem: `${autor?.name || "Um colega"} adicionou você ao atendimento`,
    automacao: "participante",
    actionUserId: quem.id
  });

  avisarTela(ticketId, companyId, [userId]);

  return { participante, jaEra: false };
};

export const removerParticipante = async ({
  ticketId,
  companyId,
  userId,
  quem
}: {
  ticketId: number;
  companyId: number;
  userId: number;
  quem: QuemPede;
}) => {
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "userId"]
  });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  if (
    !podeRemoverParticipante(ticket.userId, userId, {
      usuarioId: quem.id,
      perfil: quem.profile,
      veTodas: quem.veTodas
    })
  ) {
    throw new AppError("Só quem atende ou um administrador remove participantes.", 403);
  }

  const linha = await TicketParticipant.findOne({
    where: { ticketId, userId },
    include: [{ model: User, as: "user", attributes: ["name"] }]
  });
  if (!linha) return { removido: false };

  await linha.destroy();

  await RegistrarEventoDoTicketService({
    ticketId,
    companyId,
    type: "participant_removed",
    userId: quem.id,
    payload: { participantId: userId, participantName: (linha as any).user?.name ?? null }
  });

  avisarTela(ticketId, companyId, [userId]);

  return { removido: true };
};
