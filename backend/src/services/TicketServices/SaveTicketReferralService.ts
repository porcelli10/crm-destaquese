import TicketReferral from "../../models/TicketReferral";
import { logger } from "../../utils/logger";
import { MarcarTrafegoPago } from "../LeadOriginServices/MarcarTrafegoPagoService";
import MarcarEtiquetasDeOrigem from "../LeadOriginServices/MarcarEtiquetasDeOrigemService";

/**
 * Grava de qual anúncio o atendimento veio.
 *
 * A Meta manda o `referral` **uma vez só**, junto da primeira mensagem de quem
 * clicou num anúncio Click-to-WhatsApp. Não há endpoint para consultar isso
 * depois: o que não for gravado agora está perdido para sempre — e com ele a
 * ligação entre o dinheiro gasto no anúncio e a conversa que ele gerou.
 *
 * Por isso:
 * - nunca lança. Uma falha aqui não pode impedir a mensagem de entrar no CRM;
 *   perder a origem é ruim, perder a mensagem do cliente é pior;
 * - não sobrescreve. Se o ticket já tem origem, a primeira vale. Reentrega do
 *   webhook (a Meta reenvia quando não recebe 200 a tempo) não pode trocar o
 *   anúncio de um atendimento já atribuído.
 */
const SaveTicketReferralService = async (
  ticketId: number,
  companyId: number,
  referral: any
): Promise<void> => {
  if (!referral || typeof referral !== "object") return;

  // Sem o id do anúncio não há o que cruzar depois; o resto é enfeite.
  const sourceId = referral.source_id || referral.sourceId || null;
  if (!sourceId) return;

  try {
    const jaTem = await TicketReferral.findOne({ where: { ticketId } });
    if (jaTem) return;

    await TicketReferral.create({
      ticketId,
      companyId,
      sourceId: String(sourceId),
      sourceType: referral.source_type || null,
      sourceUrl: referral.source_url || null,
      headline: referral.headline || null,
      body: referral.body || null,
      mediaType: referral.media_type || null,
      ctwaClid: referral.ctwa_clid || null
    } as any);

    logger.info(
      `Origem gravada: ticket ${ticketId} veio do ${referral.source_type ||
        "anúncio"} ${sourceId}${
        referral.headline ? ` ("${String(referral.headline).slice(0, 60)}")` : ""
      }`
    );

    // Referral é anúncio da Meta: etiqueta "Tráfego Pago", se a empresa a criou. Não lança.
    await MarcarTrafegoPago([ticketId], companyId);
    // E a etiqueta da plataforma ("Meta"): é do CRM, que tem a prova. Não lança.
    await MarcarEtiquetasDeOrigem([ticketId], companyId);
  } catch (err) {
    logger.error(
      `Falha ao gravar a origem do ticket ${ticketId} (anúncio ${sourceId}): ${err}`
    );
  }
};

export default SaveTicketReferralService;
