import Anthropic from "@anthropic-ai/sdk";

import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import { INSTRUCOES_DO_RESUMO, limparResumo } from "../../helpers/resumoDaConversa";

/**
 * A ÚNICA chamada ao Claude do resumo da conversa.
 *
 * A chave é da PLATAFORMA (`ANTHROPIC_API_KEY` no stack file), não da empresa:
 * o resumo é recurso do CRM. Sem ela o botão aparece desabilitado com o motivo
 * (`resumoDisponivel`), em vez de falhar no clique.
 */
export const MODELO_DO_RESUMO = process.env.ANTHROPIC_SUMMARY_MODEL || "claude-opus-5-5";

export const resumoDisponivel = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY);

let cliente: Anthropic | null = null;
const obterCliente = (): Anthropic => {
  if (!cliente) {
    cliente = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY,
      timeout: 120 * 1000,
      maxRetries: 2
    });
  }
  return cliente;
};

export const gerarResumoComClaude = async (
  pedido: string
): Promise<{ texto: string; modelo: string }> => {
  if (!resumoDisponivel()) {
    throw new AppError("O resumo por IA não está configurado neste servidor (falta ANTHROPIC_API_KEY).", 400);
  }

  let resposta: Anthropic.Beta.BetaMessage;
  try {
    resposta = await obterCliente().beta.messages.create({
      model: MODELO_DO_RESUMO,
      max_tokens: 4000,
      // resumir é tarefa simples: esforço baixo gasta menos e responde mais rápido
      output_config: { effort: "low" },
      // se o modelo recusar por política, a própria API tenta outro modelo
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: INSTRUCOES_DO_RESUMO,
      messages: [{ role: "user", content: pedido }]
    } as any);
  } catch (err) {
    if (err instanceof Anthropic.RateLimitError) {
      throw new AppError("A IA está com muitos pedidos agora. Tente de novo em instantes.", 429);
    }
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      logger.error(`[resumo-ia] chave recusada pela Anthropic: ${err.message}`);
      throw new AppError("A chave da IA foi recusada. Avise o suporte.", 502);
    }
    if (err instanceof Anthropic.APIError) {
      logger.error(`[resumo-ia] erro da API (${err.status}): ${err.message}`);
      throw new AppError("A IA não respondeu agora. Tente de novo em instantes.", 502);
    }
    logger.error(`[resumo-ia] falha ao chamar a IA: ${(err as Error)?.message}`);
    throw new AppError("Não foi possível falar com a IA agora. Tente de novo.", 502);
  }

  if (resposta.stop_reason === "refusal") {
    throw new AppError("A IA se recusou a resumir esta conversa.", 422);
  }

  const texto = limparResumo(
    resposta.content
      .filter((b): b is Anthropic.Beta.BetaTextBlock => b.type === "text")
      .map(b => b.text)
      .join("\n")
  );

  if (!texto) {
    throw new AppError("A IA devolveu um resumo vazio. Tente de novo.", 502);
  }

  return { texto, modelo: resposta.model || MODELO_DO_RESUMO };
};
