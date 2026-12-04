import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";

/**
 * Chave por empresa (Configurações › Opções › Atendimento). Só "enabled"
 * liga; ausente = DESLIGADA (padrão trocado em 2026-12-03, decisão do Fabio:
 * ligada só na IBTECH). Manda nas duas travas (puxar e responder) e no
 * "responder assume" não tomar pendente de outro dono.
 */
export const CHAVE_TRAVA_DO_DONO = "travarAtendimentoDeOutro";

export const travaDoDonoLigada = async (companyId: number): Promise<boolean> => {
  const setting = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_TRAVA_DO_DONO
  });
  return setting?.value === "enabled";
};

interface Request {
  ticketId: number | string;
  companyId: number;
  actionUserId: number | string;
  actionProfile?: string;
  novoUserId?: number | string | null;
}

/**
 * Atendimento que JÁ tem atendente não pode ser puxado por outro atendente
 * (pedido do Fabio, 2026-12-03).
 *
 * Vale para o `PUT /tickets/:id` do painel — o Aceitar dos três lugares, o
 * Transferir e qualquer chamada direta. Regra:
 *
 * - o ticket tem dono, e quem pede NÃO é o dono;
 * - o corpo traz um `userId` diferente do dono atual.
 *
 * Atendente comum não puxa para si nem repassa a conversa de colega para um
 * terceiro. Admin faz as duas coisas (puxar e redistribuir a equipe) desde
 * 2026-12-04.
 *
 * Mudar só o status (finalizar, devolver) não é "puxar" e não passa por aqui.
 * O próprio dono transferir o atendimento dele continua livre.
 *
 * Fora do `UpdateTicketService` de propósito: automação, rateio, aceite pelo
 * celular e scripts não são uma pessoa puxando conversa de colega.
 */
const TravaDeDonoDoTicketService = async ({
  ticketId,
  companyId,
  actionUserId,
  actionProfile,
  novoUserId
}: Request): Promise<void> => {
  if (novoUserId === undefined) return;
  // Admin puxa para si e repassa para um terceiro (2026-12-04, Fabio: "o
  // admin pode puxar a conversa de outro sim"). Em 03/12 o admin não podia
  // puxar; a decisão mudou no dia seguinte.
  if (actionProfile === "admin") return;

  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "userId"]
  });
  if (!ticket || !ticket.userId) return;

  const dono = Number(ticket.userId);
  if (dono === Number(actionUserId)) return;
  if (novoUserId !== null && Number(novoUserId) === dono) return;
  if (!(await travaDoDonoLigada(companyId))) return;

  const usuario = await User.findByPk(dono, { attributes: ["name"] });
  const nome = usuario?.name ? ` com ${usuario.name}` : " com outro atendente";
  throw new AppError(
    `Este atendimento já está${nome}. Peça para ele transferir ou fale com um administrador.`,
    403
  );
};

export default TravaDeDonoDoTicketService;
