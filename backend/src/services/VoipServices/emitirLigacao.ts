import Call from "../../models/Call";
import { getIO } from "../../libs/socket";

/**
 * Avisa a tela de quem está com o atendimento aberto. O payload é montado por
 * INCLUSÃO — nada de número de telefone nem link de gravação viajando no
 * socket; quem quer ouvir pede pela rota, que confere a empresa.
 *
 * Nunca lança: script de linha de comando não tem `getIO()`, e um erro ao
 * AVISAR não pode desfazer o que já foi gravado.
 */
export const emitirLigacao = (ligacao: Call): void => {
  try {
    const io = getIO();
    const payload = {
      action: "update",
      call: {
        id: ligacao.id,
        ticketId: ligacao.ticketId,
        userId: ligacao.userId,
        status: ligacao.status,
        durationSec: ligacao.durationSec,
        temGravacao: Boolean(ligacao.recordingUrl),
        failureReason: ligacao.failureReason
      }
    };
    if (ligacao.ticketId) {
      io.to(`${ligacao.ticketId}`).emit(`company-${ligacao.companyId}-call`, payload);
    }
    if (ligacao.userId) {
      io.to(`user-${ligacao.userId}`).emit(`company-${ligacao.companyId}-call`, payload);
    }
  } catch {
    // sem socket (script, teste): o dado já está gravado
  }
};

export default emitirLigacao;
