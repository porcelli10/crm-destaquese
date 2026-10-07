import User from "../../models/User";
import Whatsapp from "../../models/Whatsapp";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";

/**
 * Avisa, com a faixa do painel, os ADMINS da empresa de que uma conexão caiu e
 * precisa ser reconectada.
 *
 * Sem isto a única pista era o status na tela de Conexões, e ninguém olha
 * aquela tela até o cliente reclamar (Jessica - HQZ, 2026-10-07: o agente
 * mandava resposta, a Meta recusava com 190 e a conexão ficava como conectada).
 *
 * - **Só admin**: reconectar é decisão de quem administra a conta do
 *   Instagram; avisar a equipe toda seria ruído sem ação possível.
 * - **Um `emit` por destinatário, na sala `user-<id>`**, e o `companyId` entra
 *   na BUSCA dos usuários. O payload leva o nome da conexão.
 * - **Ao vivo**: quem estiver com o painel fechado não vê; a tela de Conexões
 *   continua dizendo a verdade.
 * - **NUNCA lança**: roda dentro do tratamento de um envio que já falhou.
 */
const avisarConexaoCaiu = async (
  whatsapp: Whatsapp,
  motivo: string
): Promise<void> => {
  try {
    const admins = await User.findAll({
      where: { companyId: whatsapp.companyId, profile: "admin" },
      attributes: ["id"]
    });
    if (!admins.length) return;

    const payload = {
      whatsappId: whatsapp.id,
      channel: whatsapp.channel,
      connectionName: whatsapp.instagramUsername
        ? `@${String(whatsapp.instagramUsername).replace(/^@/, "")}`
        : whatsapp.name,
      motivo
    };

    const io = getIO();
    admins.forEach(u => {
      io.to(`user-${u.id}`).emit(
        `company-${whatsapp.companyId}-connectionDown`,
        payload
      );
    });
  } catch (err: any) {
    logger.warn(
      `Aviso de conexão caída não enviado (conexão ${whatsapp.id}): ${err?.message || err}`
    );
  }
};

export default avisarConexaoCaiu;
