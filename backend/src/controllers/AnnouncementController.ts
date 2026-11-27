import { Request, Response } from "express";
import { head } from "lodash";
import fs from "fs";
import path from "path";
import { getIO } from "../libs/socket";
import Announcement from "../models/Announcement";
import AppError from "../errors/AppError";
import { podeGerenciarComunicados } from "../helpers/comunicado";
import {
  apagarComunicado,
  criarComunicado,
  editarComunicado,
  historicoDoUsuario,
  listarParaAdmin,
  marcarComoVisto,
  mudarSituacao,
  paraAdmin,
  pendentesDoUsuario,
  usuarioDoToken
} from "../services/AnnouncementService/ComunicadoService";

/*
 * Comunicados do sistema (novidades do CRM). Gerenciar e aprovar: só a
 * Empresa 1 (admin) ou super-admin. Ler: qualquer usuário logado, filtrado
 * pelo público do comunicado.
 */

const exigirGestor = async (req: Request) => {
  const usuario = await usuarioDoToken(req as any);
  if (!podeGerenciarComunicados(usuario)) {
    throw new AppError("Só a Empresa 1 gerencia os comunicados.", 403);
  }
  return usuario;
};

// Aviso global: cada painel aberto reconsulta o que é dele (o público é
// filtrado no servidor, então o evento leva só o id).
const avisarPaineis = (action: string, id: number) => {
  try {
    getIO().emit("system-announcement", { action, id });
  } catch {
    /* script sem socket */
  }
};

export const pending = async (req: Request, res: Response): Promise<Response> => {
  const usuario = await usuarioDoToken(req as any);
  return res.json(await pendentesDoUsuario(usuario.id, usuario));
};

export const history = async (req: Request, res: Response): Promise<Response> => {
  const usuario = await usuarioDoToken(req as any);
  return res.json(await historicoDoUsuario(usuario));
};

export const seen = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const clicou = req.body?.clickedCta === true;
  await marcarComoVisto(Number(id), Number(req.user.id), Number(req.user.companyId), clicou);
  return res.json({ ok: true });
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  await exigirGestor(req);
  const { situacao } = req.query as { situacao?: string };
  return res.json(await listarParaAdmin(situacao));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const usuario = await exigirGestor(req);
  const registro = await criarComunicado(req.body, usuario.id);
  return res.status(200).json(paraAdmin(registro));
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  await exigirGestor(req);
  const registro = await editarComunicado(req.params.id, req.body);
  if (registro.approvalStatus === "aprovado") avisarPaineis("update", registro.id);
  return res.status(200).json(paraAdmin(registro));
};

const situacao = (alvo: "aprovado" | "recusado" | "arquivado") =>
  async (req: Request, res: Response): Promise<Response> => {
    const usuario = await exigirGestor(req);
    const registro = await mudarSituacao(req.params.id, alvo, usuario);
    avisarPaineis(alvo === "aprovado" ? "published" : "removed", registro.id);
    return res.status(200).json(paraAdmin(registro));
  };

export const approve = situacao("aprovado");
export const reject = situacao("recusado");
export const archive = situacao("arquivado");

export const remove = async (req: Request, res: Response): Promise<Response> => {
  await exigirGestor(req);
  await apagarComunicado(req.params.id);
  return res.status(200).json({ ok: true });
};

export const mediaUpload = async (req: Request, res: Response): Promise<Response> => {
  await exigirGestor(req);
  const file = head(req.files as Express.Multer.File[]);
  if (!file) throw new AppError("Envie uma imagem.", 400);
  if (!/^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)) {
    fs.unlink(file.path, () => undefined);
    throw new AppError("A imagem precisa ser PNG, JPG, WEBP ou GIF.", 400);
  }
  const registro = await Announcement.findByPk(req.params.id);
  if (!registro) {
    fs.unlink(file.path, () => undefined);
    throw new AppError("Comunicado não encontrado.", 404);
  }
  const anterior = registro.mediaPath;
  await registro.update({ mediaPath: file.filename, mediaName: file.originalname });
  if (anterior && anterior !== file.filename) {
    const arquivo = path.resolve("public", path.basename(anterior));
    if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo);
  }
  if (registro.approvalStatus === "aprovado") avisarPaineis("update", registro.id);
  return res.json(paraAdmin(registro));
};

export const deleteMedia = async (req: Request, res: Response): Promise<Response> => {
  await exigirGestor(req);
  const registro = await Announcement.findByPk(req.params.id);
  if (!registro) throw new AppError("Comunicado não encontrado.", 404);
  if (registro.mediaPath) {
    const arquivo = path.resolve("public", path.basename(registro.mediaPath));
    if (fs.existsSync(arquivo)) fs.unlinkSync(arquivo);
  }
  await registro.update({ mediaPath: null, mediaName: null });
  return res.json(paraAdmin(registro));
};
