import axios from "axios";

import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import { INSTRUCOES_DO_RESUMO, limparResumo } from "../../helpers/resumoDaConversa";
import { derivarUrlDoAgente, ocultarSegredo } from "../../helpers/urlDoAgente";
import ListAutomationWebhooksService from "../AutomationWebhookServices/ListAutomationWebhooksService";

/**
 * A ÚNICA chamada de IA do resumo da conversa.
 *
 * Quem gera é o AGENTE de IA da empresa (repo agente-atendimento-whatsapp,
 * `POST /api/crm/<cliente>/resumo`), com a chave OpenAI DAQUELE cliente — a
 * própria, cadastrada no painel do agente, ou a geral como reserva. Assim a
 * cobrança cai na conta do cliente e nenhuma chave de IA mora no CRM.
 *
 * O endereço sai do webhook de eventos do agente (`.../evento?secret=...`),
 * trocando `evento` por `resumo` — o mesmo caminho da ficha do cliente.
 * Empresa sem agente ligado não tem resumo, e a tela diz isso.
 */

/** Endereço do agente para o resumo; prefere o webhook da conexão do atendimento. */
export const urlDoResumo = async (
  companyId: number,
  whatsappId?: number | null
): Promise<string | null> => {
  const webhooks = await ListAutomationWebhooksService(companyId);
  const daConexao = whatsappId ? webhooks.filter(w => w.whatsappId === whatsappId) : [];
  const globais = webhooks.filter(w => !w.whatsappId);
  const ordem = [...daConexao, ...globais, ...webhooks];
  return derivarUrlDoAgente(
    ordem.map(w => w.url),
    "resumo"
  );
};

export const resumoDisponivel = async (companyId: number): Promise<boolean> =>
  Boolean(await urlDoResumo(companyId));

export const gerarResumoPeloAgente = async (args: {
  companyId: number;
  whatsappId?: number | null;
  pedido: string;
}): Promise<{ texto: string; modelo: string }> => {
  const url = await urlDoResumo(args.companyId, args.whatsappId);
  if (!url) {
    throw new AppError(
      "Esta empresa não tem agente de IA ligado ao CRM, e é ele que gera o resumo.",
      400
    );
  }

  try {
    const { data } = await axios.post(
      url,
      { instrucoes: INSTRUCOES_DO_RESUMO, pedido: args.pedido },
      { timeout: 100 * 1000 }
    );
    const texto = limparResumo(data?.texto || "");
    if (!data?.ok || !texto) {
      throw new AppError("A IA devolveu um resumo vazio. Tente de novo.", 502);
    }
    return { texto, modelo: data.modelo || "openai" };
  } catch (err) {
    if (err instanceof AppError) throw err;
    const status = err?.response?.status;
    const motivo = err?.response?.data?.erro;
    logger.warn(
      `[resumo-ia] empresa ${args.companyId}: ${ocultarSegredo(url)} respondeu ${status || "sem resposta"} — ${
        motivo || err?.message
      }`
    );
    if (status === 402) {
      throw new AppError("A chave da OpenAI deste cliente está sem crédito.", 402);
    }
    if (status === 429) {
      throw new AppError("A IA está com muitos pedidos agora. Tente de novo em instantes.", 429);
    }
    if (status === 404) {
      throw new AppError("O agente de IA ainda não tem a função de resumo. Avise o suporte.", 502);
    }
    throw new AppError(
      motivo ? `Não foi possível gerar o resumo: ${motivo}.` : "O agente de IA não respondeu agora. Tente de novo.",
      502
    );
  }
};
