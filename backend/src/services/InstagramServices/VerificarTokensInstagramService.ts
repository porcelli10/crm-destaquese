import axios from "axios";
import { Op } from "sequelize";
import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { GRAPH_BASE } from "./instagramApi";
import marcarInstagramDesconectadoSeTokenInvalido from "./MarcarInstagramDesconectadoService";

/**
 * Pergunta à Meta, uma vez por dia, se o token de cada conexão de Instagram
 * ainda vale. O token pode ser invalidado a qualquer momento (troca de senha,
 * app revogado) e sem isto a queda só aparecia quando um envio falhava.
 *
 * `GET /me` é leitura pura: não envia nada nem gasta cota relevante.
 *
 * - Só o erro 190 derruba a conexão (via `marcarInstagramDesconectado...`).
 *   Rede fora, 5xx e timeout são ignorados: não provam que o token morreu, e
 *   derrubar conexão por instabilidade da Meta seria o defeito oposto.
 * - Em série: são poucas contas e a Graph não tem pressa.
 * - NUNCA lança.
 */
const VerificarTokensInstagramService = async (): Promise<void> => {
  try {
    const conexoes = await Whatsapp.findAll({
      where: {
        channel: "instagram",
        status: { [Op.ne]: "DISCONNECTED" },
        instagramAccessToken: { [Op.ne]: null }
      }
    });

    for (const whatsapp of conexoes) {
      try {
        await axios.get(`${GRAPH_BASE}/me`, {
          params: {
            fields: "user_id",
            access_token: whatsapp.instagramAccessToken
          },
          timeout: 15000
        });
      } catch (err: any) {
        await marcarInstagramDesconectadoSeTokenInvalido(whatsapp, err);
      }
    }
  } catch (err: any) {
    logger.warn(`Verificação dos tokens do Instagram falhou: ${err?.message || err}`);
  }
};

export default VerificarTokensInstagramService;
