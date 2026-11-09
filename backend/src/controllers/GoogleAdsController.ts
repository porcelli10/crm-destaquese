import { Request, Response } from "express";

import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import {
  ConectarService,
  ConferirEnvioService,
  ConviteService,
  CriarAcaoService,
  DesconectarService,
  VinculoService,
  EscolherService,
  ListarAcoesService,
  ListarContasService,
  StatusService,
  UrlDeAutorizacaoService,
  lerState
} from "../services/GoogleAdsServices/GoogleAdsConnectService";

/**
 * Só admin. Conectar o Google Ads dá ao CRM o direito de gravar conversão na
 * conta de anúncios do cliente, e conversão falsa não se apaga.
 */
const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const status = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.status(200).json(await StatusService(req.user.companyId));
};

export const authUrl = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId, id } = req.user;
  return res
    .status(200)
    .json({ url: UrlDeAutorizacaoService(companyId, Number(id)) });
};

/**
 * NÃO passa por `isAuth`: quem chega é o navegador redirecionado pelo Google,
 * sem cabeçalho de sessão. Quem identifica a empresa é o `state`, um JWT
 * assinado e válido por 10 minutos — não o troque por um `companyId` solto, ou
 * qualquer um plantaria a própria conta de anúncios na empresa de outro.
 *
 * Responde 200 mesmo no erro, de propósito: a página precisa carregar para
 * avisar o opener e se fechar. Um 4xx deixaria o popup numa tela de erro do
 * navegador e o modal esperando para sempre. Mesma regra do Instagram.
 */
export const callback = async (
  req: Request,
  res: Response
): Promise<void> => {
  const { code, state, error } = req.query as any;
  let mensagem = "";

  try {
    if (error) throw new AppError(String(error), 400);
    if (!code || !state) throw new AppError("Autorização incompleta.", 400);

    const { companyId } = lerState(String(state));
    await ConectarService(companyId, String(code));
  } catch (err: any) {
    mensagem = err?.message || "Não foi possível conectar o Google Ads.";
    logger.error(`[google-ads] callback falhou: ${mensagem}`);
  }

  const ok = !mensagem;
  res.status(200).send(`<!doctype html><meta charset="utf-8">
<title>Google Ads</title>
<body style="font-family:system-ui;padding:32px;text-align:center">
<p>${ok ? "Conta conectada. Pode fechar esta janela." : mensagem.replace(/</g, "&lt;")}</p>
<script>
  try { window.opener && window.opener.postMessage(
    { fonte: "google-ads", ok: ${ok} }, "*"); } catch (e) {}
  setTimeout(function () { window.close(); }, ${ok ? 800 : 4000});
</script>
</body>`);
};

export const contas = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res
    .status(200)
    .json({ contas: await ListarContasService(req.user.companyId) });
};

export const acoes = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res
    .status(200)
    .json({ acoes: await ListarAcoesService(req.user.companyId) });
};

export const escolher = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await EscolherService(req.user.companyId, req.body);
  return res.status(200).json(await StatusService(req.user.companyId));
};

export const desconectar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await DesconectarService(req.user.companyId);
  return res.status(200).json({ ok: true });
};

export const vinculo = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.status(200).json(await VinculoService(req.user.companyId));
};

export const convite = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.status(200).json(await ConviteService(req.user.companyId));
};

export const criarAcao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await CriarAcaoService(req.user.companyId);
  return res.status(200).json(await StatusService(req.user.companyId));
};

export const conferirEnvio = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  await ConferirEnvioService(req.user.companyId);
  return res.status(200).json(await StatusService(req.user.companyId));
};
