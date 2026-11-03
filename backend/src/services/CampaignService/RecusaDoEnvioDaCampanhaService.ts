import { Op } from "sequelize";
import CampaignShipping from "../../models/CampaignShipping";
import { logger } from "../../utils/logger";

/**
 * A Meta recusou DEPOIS uma mensagem que uma campanha mandou: o envio deixa de
 * contar como entregue e vira falha, com o motivo.
 *
 * O POST do template é ACEITO (devolve wamid, e o disparo grava `deliveredAt`)
 * e a recusa chega minutos depois no webhook de status. Sem isto, a campanha 15
 * da CB iPhones (03/11/2026) apareceu "FINALIZADA, 13 entregues" com as 13
 * recusadas por 131042 (conta sem forma de pagamento).
 *
 * Só falha "entra": a recusa é terminal (a mesma régua do `deveAplicarAck`), e
 * um envio já marcado como falha não é tocado. Nunca lança — roda no meio do
 * webhook, e um erro aqui não pode atrapalhar a atualização da mensagem.
 */
const RecusaDoEnvioDaCampanhaService = async (
  messageId: string,
  motivo: string | null
): Promise<number> => {
  try {
    if (!messageId) return 0;
    const [afetados] = await CampaignShipping.update(
      {
        deliveredAt: null,
        failedAt: new Date(),
        failureReason: motivo || "Recusada pela Meta depois do envio"
      },
      { where: { messageId, failedAt: { [Op.is]: null } } }
    );
    if (afetados) {
      logger.warn(
        `[campanha] envio ${messageId} recusado pela Meta depois de aceito: virou falha`
      );
    }
    return afetados;
  } catch (err: any) {
    logger.error(`[campanha] falha ao marcar recusa de ${messageId}: ${err.message}`);
    return 0;
  }
};

export default RecusaDoEnvioDaCampanhaService;
