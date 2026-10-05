import { Request, Response } from "express";

import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import {
  ConectarMessengerService,
  UrlDeAutorizacaoService,
  credenciaisConfiguradas,
  lerState
} from "../services/MessengerServices/MessengerConnectService";

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const config = async (
  req: Request,
  res: Response
): Promise<Response> =>
  res.status(200).json({ configurado: credenciaisConfiguradas() });

export const authUrl = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId, id } = req.user;
  const origem = typeof req.query.origem === "string" ? req.query.origem : null;

  return res
    .status(200)
    .json({ url: UrlDeAutorizacaoService(companyId, Number(id), origem) });
};

const origemDoState = (state?: string): string | null => {
  if (!state) return null;
  try {
    return lerState(state).origem;
  } catch {
    return null;
  }
};

/**
 * Página que fecha o popup e avisa o painel. Responde 200 mesmo no erro: ela
 * precisa carregar para avisar o opener e se fechar — um 4xx deixaria o popup
 * numa tela de erro do navegador e o modal esperando para sempre.
 *
 * O `postMessage` leva só `{ handle, pages: [{id, name}] }`: os tokens das
 * Páginas ficam no Redis.
 */
const paginaDeFechamento = (
  ok: boolean,
  mensagem: string,
  conta: any = null,
  origem: string | null = null
): string => {
  const destino = origem || process.env.FRONTEND_URL || "*";
  const texto = mensagem.replace(/</g, "&lt;").replace(/"/g, "&quot;");

  return `<!doctype html>
<html lang="pt-br"><head><meta charset="utf-8"><title>Messenger</title></head>
<body style="font-family: system-ui, sans-serif; padding: 32px; color: #1A1A1A; background: #F5F3EF;">
  <p>${texto}</p>
  <script>
    try {
      window.opener && window.opener.postMessage(
        {
          source: "messenger-login",
          ok: ${ok ? "true" : "false"},
          message: "${texto}",
          account: ${JSON.stringify(conta).replace(/</g, "\\u003c")}
        },
        ${JSON.stringify(destino)}
      );
    } catch (e) {}
    setTimeout(function () { window.close(); }, ${ok ? 300 : 5000});
  </script>
</body></html>`;
};

/**
 * SEM isAuth, e tem de continuar assim: quem chega aqui é o navegador
 * redirecionado pelo Facebook, sem cabeçalho de sessão. A empresa vem do
 * `state` assinado.
 */
export const callback = async (req: Request, res: Response): Promise<void> => {
  const { code, state, error, error_description: errorDescription } =
    req.query as Record<string, string>;
  const origem = origemDoState(state);

  try {
    if (error) {
      throw new AppError(
        error === "access_denied"
          ? "Autorização cancelada."
          : `O Facebook recusou a autorização (${errorDescription || error}).`,
        400
      );
    }
    if (!code || !state) {
      throw new AppError("Retorno do Facebook incompleto.", 400);
    }

    const { companyId } = lerState(state);
    const conta = await ConectarMessengerService(companyId, code);

    res
      .status(200)
      .send(
        paginaDeFechamento(
          true,
          "Facebook autorizado. Pode fechar esta janela.",
          conta,
          origem
        )
      );
  } catch (err: any) {
    const meta = err?.response?.data?.error;
    logger.error(
      `Messenger callback: ${
        meta ? `#${meta.code} ${meta.message}` : err?.message || err
      }`
    );
    res
      .status(200)
      .send(
        paginaDeFechamento(
          false,
          err instanceof AppError
            ? err.message
            : meta?.message || "Não foi possível conectar o Messenger.",
          null,
          origem
        )
      );
  }
};
