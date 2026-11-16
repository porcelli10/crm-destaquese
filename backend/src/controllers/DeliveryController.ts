import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  atualizarEntrega,
  carregarEntrega,
  chegandoManual,
  criarEntrega,
  encerrarEntrega,
  iniciarEntrega,
  listarEntregas,
  listarMotoboys,
  localizacaoDoCliente,
  salvarMotoboy,
  serializarEntrega,
  serializarMotoboy,
  trajetoDaEntrega,
  trocarTokenDoMotoboy
} from "../services/DeliveryServices/DeliveryService";

/*
 * Entregas e buscas com motoboy. Qualquer usuário da empresa cria, despacha e
 * encerra; cadastrar motoboy (e ver o identificador do app dele) é de admin.
 */

const ehAdmin = (req: Request) => req.user.profile === "admin";
const exigirAdmin = (req: Request) => {
  if (!ehAdmin(req)) throw new AppError("ERR_NO_PERMISSION", 403);
};

// "Avisar o cliente" nasce ligado: só `false` explícito desliga.
const avisar = (v: any) => v !== false && v !== "false";

export const couriers = async (req: Request, res: Response): Promise<Response> =>
  res.json(await listarMotoboys(req.user.companyId, ehAdmin(req)));

export const storeCourier = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const c = await salvarMotoboy(req.user.companyId, req.body || {});
  return res.json(serializarMotoboy(c, true));
};

export const updateCourier = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const c = await salvarMotoboy(req.user.companyId, req.body || {}, req.params.id);
  return res.json(serializarMotoboy(c, true));
};

export const regenerateCourierToken = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const c = await trocarTokenDoMotoboy(req.user.companyId, req.params.id);
  return res.json(serializarMotoboy(c, true));
};

/** O endereço que vai no campo "Server URL" do app de rastreio. */
export const setup = async (req: Request, res: Response): Promise<Response> => {
  const backend = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  return res.json({ serverUrl: backend ? `${backend}/public/rastreio` : null });
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { situacao, searchParam } = req.query as any;
  return res.json(
    await listarEntregas({ companyId: req.user.companyId, admin: ehAdmin(req), situacao, searchParam })
  );
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const e = await carregarEntrega(req.params.id, req.user.companyId);
  return res.json({ ...serializarEntrega(e, ehAdmin(req)), trajeto: await trajetoDaEntrega(e) });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const e = await criarEntrega(req.user.companyId, Number(req.user.id), req.body || {});
  return res.json(serializarEntrega(e, ehAdmin(req)));
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  const e = await atualizarEntrega(req.params.id, req.user.companyId, req.body || {});
  return res.json(serializarEntrega(e, ehAdmin(req)));
};

const responderMudanca = (req: Request, res: Response, r: { entrega: any; envio: any }) =>
  res.json({ entrega: serializarEntrega(r.entrega, ehAdmin(req)), envio: r.envio });

export const start = async (req: Request, res: Response): Promise<Response> =>
  responderMudanca(
    req,
    res,
    await iniciarEntrega(req.params.id, req.user.companyId, avisar(req.body?.avisarCliente))
  );

export const arriving = async (req: Request, res: Response): Promise<Response> =>
  responderMudanca(req, res, await chegandoManual(req.params.id, req.user.companyId));

export const finish = async (req: Request, res: Response): Promise<Response> =>
  responderMudanca(
    req,
    res,
    await encerrarEntrega(req.params.id, req.user.companyId, "concluida", avisar(req.body?.avisarCliente))
  );

export const cancel = async (req: Request, res: Response): Promise<Response> =>
  responderMudanca(req, res, await encerrarEntrega(req.params.id, req.user.companyId, "cancelada", false));

export const customerLocation = async (req: Request, res: Response): Promise<Response> =>
  res.json(await localizacaoDoCliente(String(req.query.ticketId || ""), req.user.companyId));
