import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { CHAVE_ESCOLHER_ATENDENTE } from "./AutorDaRespostaNoPainelService";
import { travaDoDonoLigada } from "./TravaDeDonoDoTicketService";
import { ehParticipante } from "./EhParticipanteDoTicket";

/**
 * No atendimento que tem dono, só o DONO escreve pelo painel (pedido do
 * Fabio, 2026-12-03). Admin escreve direto, sem assumir (2026-12-04, Fabio:
 * "o admin pode responder direto também"). Irmã da
 * `TravaDeDonoDoTicketService`, que impede puxar o atendimento.
 *
 * - Só `open`/`pending` com `userId` de outra pessoa.
 * - **Exceção: "Escolher o atendente ao aceitar" ligado.** Ali o login é o do
 *   balcão e o atendimento fica no nome de quem vai atender — é exatamente o
 *   caso em que o logado escreve no ticket de outro, de propósito.
 * - Lança ANTES de qualquer envio: nada sai para o cliente.
 */
const TravaDeEnvioNoTicketService = async (
  ticket: Pick<Ticket, "id" | "userId" | "status">,
  usuarioLogadoId: number,
  companyId: number,
  perfil?: string
): Promise<void> => {
  if (perfil === "admin") return;
  const dono = Number(ticket?.userId) || null;
  if (!dono || dono === Number(usuarioLogadoId)) return;
  if (ticket.status !== "open" && ticket.status !== "pending") return;
  if (!(await travaDoDonoLigada(companyId))) return;

  const escolha = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_ESCOLHER_ATENDENTE
  });
  if (escolha?.value === "enabled") return;

  // Participante do atendimento (2026-12-04) escreve ao cliente: foi o dono
  // ou um admin que o pôs ali para isso.
  if (await ehParticipante(ticket.id, usuarioLogadoId)) return;

  const usuario = await User.findByPk(dono, { attributes: ["name"] });
  const com = usuario?.name ? ` com ${usuario.name}` : " com outro atendente";
  throw new AppError(
    `Este atendimento está${com}. Só quem atende pode responder — peça a transferência.`,
    403
  );
};

export default TravaDeEnvioNoTicketService;
