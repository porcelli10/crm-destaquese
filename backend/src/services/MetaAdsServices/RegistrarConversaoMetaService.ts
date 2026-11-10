import MetaConversionLog, { OrigemDaConversao } from "../../models/MetaConversionLog";
import RegistrarExecucaoService from "../KanbanAutomationServices/RegistrarExecucaoService";
import { colunaAtualDoCard } from "../../helpers/colunaDoCard";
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

/** Gravado em `KanbanAutomationRuns.event` quando quem enviou foi o SISTEMA. */
export const EVENTO_DO_SISTEMA = "system";

/** O nome que a linha ganha no histórico, por origem do envio. */
export const NOME_NO_HISTORICO: Partial<Record<OrigemDaConversao, string>> = {
  agendamento: "Conversão para a Meta — agendamento",
  venda: "Conversão para a Meta — venda"
};

/**
 * O envio que o SISTEMA faz sozinho (agendamento, venda) também entra no
 * histórico de execuções — o do card e o da gaveta da coluna.
 *
 * Sem isto a equipe via só as automações: o card entrava em "Agendado", o
 * histórico mostrava "Público da Meta" e nada sobre a conversão, e a leitura
 * era "a conversão não foi" (Destaque-se, 10/11/2026) — quando ela tinha saído
 * no mesmo segundo, pelo código. O envio por AUTOMAÇÃO não entra aqui: a
 * própria automação já grava a linha dela.
 */
const anotarNoHistorico = async (r: Request): Promise<void> => {
  const nome = NOME_NO_HISTORICO[r.origin];
  if (!nome || !r.ticketId) return;
  try {
    const coluna = await colunaAtualDoCard(r.ticketId, r.companyId);
    const destino = r.config?.name || r.datasetId || r.config?.datasetId || "";
    await RegistrarExecucaoService({
      ticketId: r.ticketId,
      companyId: r.companyId,
      automationId: null,
      tagId: coluna?.id ?? null,
      automationName: nome,
      columnName: coluna?.name ?? null,
      event: EVENTO_DO_SISTEMA,
      acoes: [
        {
          type: "meta_event",
          ok: !r.erro,
          motivo: r.erro
            ? String(r.erro).slice(0, 300)
            : `${r.eventName}${destino ? ` → ${destino}` : ""}`
        }
      ]
    });
  } catch (err) {
    logger.warn(`[meta-capi] não consegui anotar o envio no histórico do card: ${err}`);
  }
};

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
  await anotarNoHistorico(r);
};

export default RegistrarConversaoMetaService;
