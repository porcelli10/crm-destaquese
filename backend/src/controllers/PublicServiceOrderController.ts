import { Request, Response } from "express";

import {
  showByToken,
  decideByToken
} from "../services/ServiceOrderServices/PublicServiceOrderService";
import { PainelTvPorTokenService } from "../services/ServiceOrderServices/PainelTvDaOsService";

/*
 * Rotas SEM autenticação: quem chega aqui é o cliente da loja, pelo link que
 * recebeu no WhatsApp. Não há sessão, não há empresa no request — quem
 * identifica a O.S. é o token de 32 hexadecimais da própria URL.
 *
 * Por isso o serviço monta a resposta campo a campo, por INCLUSÃO. Devolver o
 * registro e apagar dois campos deixaria a senha do aparelho vazar no dia em
 * que alguém acrescentasse uma coluna no model.
 */
export const show = async (req: Request, res: Response): Promise<Response> => {
  return res.json(await showByToken(req.params.token));
};

// POST /public/service-orders/:token/decision  { decision: "aprovado" | "reprovado" }
export const decide = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { decision } = req.body;

  return res.json(await decideByToken(req.params.token, decision));
};

// GET /public/os-tv/:token — o painel do Modo TV. Sem login: o token é da
// empresa, e a resposta não traz dado de cliente (ver PainelTvDaOsService).
export const tv = async (req: Request, res: Response): Promise<Response> => {
  res.set("Cache-Control", "no-store");
  return res.json(await PainelTvPorTokenService(req.params.token));
};
