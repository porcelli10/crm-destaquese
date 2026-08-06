import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import {
  ListInstagramAccountsService,
  SubscribeInstagramPageService
} from "../services/InstagramServices/InstagramConnectService";

/**
 * A mensagem de erro da Meta vai para o log ANTES de virar AppError.
 *
 * Sem isto a falha só existia no toast do navegador: o servidor não registrava
 * nada, e diagnosticar exigia pedir ao usuário que repetisse o passo com a
 * tela aberta. Um caminho de erro que não deixa rastro é pior do que um erro
 * feio — foi o que aconteceu na primeira conexão real, em 2026-08-06.
 */
const logMetaError = (contexto: string, err: any): string => {
  const meta = err?.response?.data?.error;
  const detalhe = meta
    ? `#${meta.code}${meta.error_subcode ? `/${meta.error_subcode}` : ""} ${meta.message}`
    : err?.message || String(err);
  logger.error(`Instagram ${contexto}: ${detalhe}`);
  return meta?.message || err?.message || null;
};

/**
 * Troca o `code` do popup do Facebook pelas contas do Instagram que o usuário
 * administra. Nada é gravado aqui — a tela mostra a lista, o usuário escolhe e
 * a conexão nasce no POST /whatsapp de sempre.
 *
 * POST /instagram/accounts
 * body: { code }
 */
export const accounts = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { code } = req.body;

  if (!code) {
    throw new AppError("Código de autorização ausente.", 400);
  }

  try {
    const result = await ListInstagramAccountsService(code);

    if (!result.length) {
      throw new AppError(
        "Nenhuma conta profissional do Instagram foi encontrada. A conta precisa ser Comercial ou de Criador e estar vinculada a uma Página do Facebook que você administre.",
        400
      );
    }

    return res.status(200).json(result);
  } catch (err: any) {
    if (err instanceof AppError) throw err;
    const metaMsg = logMetaError("accounts", err);
    throw new AppError(
      metaMsg || "Falha ao conectar o Instagram",
      400
    );
  }
};

/**
 * Inscreve o app nos webhooks da Página escolhida. Roda antes de salvar a
 * conexão: se falhar, a conexão não deve ser criada — ela receberia nada.
 *
 * POST /instagram/subscribe
 * body: { pageId, accessToken }
 */
export const subscribe = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { pageId, accessToken } = req.body;

  if (!pageId || !accessToken) {
    throw new AppError("pageId e accessToken são obrigatórios.", 400);
  }

  logger.info(`Instagram subscribe: tentando inscrever a Página ${pageId}`);

  try {
    await SubscribeInstagramPageService(pageId, accessToken);
    return res.status(200).json({ subscribed: true });
  } catch (err: any) {
    const metaMsg = logMetaError(`subscribe (Página ${pageId})`, err);
    throw new AppError(
      metaMsg || "Falha ao inscrever a Página nos webhooks do Instagram",
      400
    );
  }
};
