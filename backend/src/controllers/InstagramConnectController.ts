import { Request, Response } from "express";

import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import {
  ConectarInstagramService,
  UrlDeAutorizacaoService,
  credenciaisConfiguradas,
  lerState
} from "../services/InstagramServices/InstagramConnectService";

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

/**
 * A mensagem de erro da Meta vai para o log ANTES de virar resposta.
 *
 * Sem isto a falha só existia no toast do navegador: o servidor não registrava
 * nada, e diagnosticar exigia pedir ao usuário que repetisse o passo com a tela
 * aberta. Um caminho de erro que não deixa rastro é pior do que um erro feio —
 * foi o que aconteceu na primeira conexão real, em 2026-08-06.
 */
const logMetaError = (contexto: string, err: any): string | null => {
  const meta = err?.response?.data?.error;
  const detalhe = meta
    ? `#${meta.code}${meta.error_subcode ? `/${meta.error_subcode}` : ""} ${
        meta.message
      }`
    : err?.message || String(err);
  logger.error(`Instagram ${contexto}: ${detalhe}`);
  return meta?.message || err?.message || null;
};

/**
 * Está configurado para conectar? A tela pergunta ao abrir, para desabilitar o
 * botão com uma explicação em vez de deixar o usuário descobrir no clique.
 *
 * GET /instagram/config
 */
export const config = async (
  req: Request,
  res: Response
): Promise<Response> =>
  res.status(200).json({ configurado: credenciaisConfiguradas() });

/**
 * URL da tela de consentimento, para o frontend abrir num popup.
 *
 * GET /instagram/auth-url
 */
export const authUrl = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId, id } = req.user;
  // Opcional: quem abre o popup fora do painel diz pra onde o resultado volta
  // (tem de estar em INSTAGRAM_ORIGENS_EXTRAS). Sem ela, é o painel, como antes.
  const origem = typeof req.query.origem === "string" ? req.query.origem : null;

  return res
    .status(200)
    .json({ url: UrlDeAutorizacaoService(companyId, Number(id), origem) });
};

/** Origem de retorno que veio no state, sem lançar (o erro já é tratado). */
const origemDoState = (state?: string): string | null => {
  if (!state) return null;
  try {
    return lerState(state).origem;
  } catch {
    return null;
  }
};

/** Página mínima que fecha o popup e avisa a janela que o abriu. */
const paginaDeFechamento = (
  ok: boolean,
  mensagem: string,
  conta: any = null,
  origem: string | null = null
): string => {
  const destino = origem || process.env.FRONTEND_URL || "*";
  const texto = mensagem.replace(/</g, "&lt;").replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="pt-br"><head><meta charset="utf-8"><title>Instagram Direct</title></head>
<body style="font-family: system-ui, sans-serif; padding: 32px; color: #1A1A1A; background: #F5F3EF;">
  <p>${texto}</p>
  <script>
    try {
      window.opener && window.opener.postMessage(
        {
          source: "instagram-login",
          ok: ${ok ? "true" : "false"},
          message: "${texto}",
          account: ${JSON.stringify(conta)}
        },
        ${JSON.stringify(destino)}
      );
    } catch (e) {}
    setTimeout(function () { window.close(); }, ${ok ? 300 : 5000});
  </script>
</body></html>`;
};

/**
 * Callback do OAuth. Rota PÚBLICA — quem chega aqui é o navegador redirecionado
 * pelo Instagram, sem cabeçalho de sessão. Quem identifica a empresa é o
 * `state` assinado, verificado em `lerState`.
 *
 * Este caminho é o que vai no campo "OAuth redirect URI" do produto Instagram
 * no app da Meta, EXATO e sem barra no fim:
 * https://api2.destaqueseagora.com.br/instagram/callback
 *
 * Responde 200 mesmo no erro, de propósito: a página precisa carregar para
 * conseguir avisar o opener e fechar. Um 4xx aqui deixaria o popup aberto numa
 * tela de erro do navegador, e o modal esperando para sempre.
 */
export const callback = async (req: Request, res: Response): Promise<void> => {
  const { code, state, error, error_description: errorDescription } =
    req.query as Record<string, string>;
  // Lida antes de tudo: até o aviso de erro tem de voltar pra janela certa.
  const origem = origemDoState(state);

  try {
    if (error) {
      throw new AppError(
        error === "access_denied"
          ? "Autorização cancelada."
          : `O Instagram recusou a autorização (${
              errorDescription || error
            }).`,
        400
      );
    }
    if (!code || !state) {
      throw new AppError("Retorno do Instagram incompleto.", 400);
    }

    const { companyId } = lerState(state);
    const conta = await ConectarInstagramService(companyId, code);

    res
      .status(200)
      .send(
        paginaDeFechamento(
          true,
          "Instagram autorizado. Pode fechar esta janela.",
          conta,
          origem
        )
      );
  } catch (err: any) {
    // Loga sempre, inclusive AppError: este é o único rastro que sobra de uma
    // conexão que falhou, já que a resposta é uma página que se fecha sozinha.
    const metaMsg = logMetaError("callback", err);

    res
      .status(200)
      .send(
        paginaDeFechamento(
          false,
          metaMsg || "Não foi possível conectar o Instagram.",
          null,
          origem
        )
      );
  }
};
