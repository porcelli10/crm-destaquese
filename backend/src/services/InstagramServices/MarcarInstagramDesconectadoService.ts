import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { getIO } from "../../libs/socket";
import avisarConexaoCaiu from "./AvisarConexaoCaiuService";
import { conexaoCaiu } from "../WhatsappService/AvisarQuedaDeConexaoService";

/**
 * A Meta devolve o erro 190 (OAuthException) quando o token da conta não vale
 * mais: o dono trocou a senha, revogou o acesso ou a sessão foi invalidada.
 * Nenhum retry resolve — só reautorizar.
 *
 * Até 2026-10-07 nada olhava esse erro: a conexão da Jessica - HQZ (97) ficou
 * CONNECTED na tela enquanto TODO envio falhava com 190, e quem notou foi o
 * cliente. A tela tem de mostrar a verdade ("Reconectar Instagram").
 *
 * O token é apagado, como no "Desconectar": com ele gravado, o "Tentar
 * novamente" marcaria a conexão CONNECTED outra vez, mentindo.
 */
export const ehTokenInvalidoDaMeta = (err: any): boolean => {
  const meta = err?.response?.data?.error;
  return meta?.code === 190;
};

/** NUNCA lança: roda dentro do catch de um envio que já vai falhar. */
const marcarInstagramDesconectadoSeTokenInvalido = async (
  whatsapp: Whatsapp,
  err: any
): Promise<void> => {
  try {
    if (!ehTokenInvalidoDaMeta(err)) return;
    if (whatsapp.status === "DISCONNECTED" && !whatsapp.instagramAccessToken) {
      return;
    }

    await whatsapp.update({
      status: "DISCONNECTED",
      instagramAccessToken: null,
      instagramTokenExpiresAt: null
    });
    logger.warn(
      `Instagram: token recusado pela Meta (190) — conexão ${whatsapp.id} marcada como DISCONNECTED, precisa reconectar`
    );
    conexaoCaiu(whatsapp.id, "token do Instagram recusado pela Meta");

    try {
      getIO()
        .to(`company-${whatsapp.companyId}-mainchannel`)
        .emit(`company-${whatsapp.companyId}-whatsappSession`, {
          action: "update",
          session: whatsapp
        });
    } catch {
      // sem socket (script) o banco já está certo; a tela vê no F5
    }

    await avisarConexaoCaiu(
      whatsapp,
      "A autorização do Instagram foi revogada ou a senha da conta mudou."
    );
  } catch (e: any) {
    logger.warn(
      `Instagram: não consegui marcar a conexão ${whatsapp.id} como desconectada: ${e?.message || e}`
    );
  }
};

export default marcarInstagramDesconectadoSeTokenInvalido;
