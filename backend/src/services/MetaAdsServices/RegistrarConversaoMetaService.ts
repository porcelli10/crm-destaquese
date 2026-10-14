import MetaConversionLog, { OrigemDaConversao } from "../../models/MetaConversionLog";
import { logger } from "../../utils/logger";

interface Request {
  companyId: number;
  ticketId?: number | null;
  config?: { id: number; name?: string | null; datasetId?: string | null } | null;
  datasetId?: string | null;
  eventName: string;
  eventId?: string | null;
  value?: number | null;
  origin: OrigemDaConversao;
  erro?: string | null;
  automationId?: number | null;
}

/**
 * Anota uma tentativa de enviar evento à Meta. NUNCA lança: roda depois de o
 * evento já ter saído (ou falhado), e um erro ao ANOTAR não pode virar falha
 * de envio — senão a trava é liberada e a Meta recebe o mesmo evento de novo.
 */
const RegistrarConversaoMetaService = async (r: Request): Promise<void> => {
  try {
    await MetaConversionLog.create({
      companyId: r.companyId,
      ticketId: r.ticketId ?? null,
      configId: r.config?.id ?? null,
      configName: r.config?.name || null,
      datasetId: r.datasetId || r.config?.datasetId || null,
      eventName: r.eventName,
      eventId: r.eventId || null,
      value: r.value && r.value > 0 ? r.value : null,
      origin: r.origin,
      status: r.erro ? "falhou" : "enviado",
      // Texto da Meta pode vir enorme; o que importa cabe em 1000.
      error: r.erro ? String(r.erro).slice(0, 1000) : null,
      automationId: r.automationId ?? null
    } as any);
  } catch (err) {
    logger.warn(`[meta-capi] não consegui registrar o log do evento: ${err}`);
  }
};

export default RegistrarConversaoMetaService;
