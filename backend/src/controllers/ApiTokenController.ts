import { Request, Response } from "express";

import AppError from "../errors/AppError";
import * as ApiTokenService from "../services/ApiTokenServices/ApiTokenService";

/**
 * Tokens de API da empresa — a área da aba API do painel.
 *
 * **Admin, inclusive para LER.** A lista não expõe o token (só o hash existe
 * depois da criação), mas diz quais integrações têm acesso ao movimento da
 * empresa e quando usaram — informação de gestão, e quem pudesse criar um
 * token daria a si mesmo acesso externo ao CRM inteiro.
 */
const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json({ tokens: await ApiTokenService.listar(req.user.companyId) });
};

/**
 * Responde o token EM CLARO uma única vez. A tela mostra e manda copiar; um
 * F5 depois disso não o traz de volta — é a régua de senha.
 */
export const store = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const { name, whatsappId } = req.body as {
    name?: string;
    whatsappId?: number | string | null;
  };

  const resultado = await ApiTokenService.criar({
    companyId: req.user.companyId,
    userId: Number(req.user.id),
    name: String(name || ""),
    whatsappId: whatsappId ? Number(whatsappId) : null
  });

  return res.status(201).json(resultado);
};

export const remove = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const { id } = req.params;
  const registro = await ApiTokenService.revogar(req.user.companyId, Number(id));
  return res.json({ registro });
};
