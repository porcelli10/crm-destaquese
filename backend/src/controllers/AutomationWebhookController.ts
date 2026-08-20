import { Request, Response } from "express";

import AppError from "../errors/AppError";
import ListAutomationWebhooksService from "../services/AutomationWebhookServices/ListAutomationWebhooksService";
import SaveAutomationWebhooksService from "../services/AutomationWebhookServices/SaveAutomationWebhooksService";

/**
 * Os webhooks de automação (IA).
 *
 * **Só admin, inclusive para LER** — e isso é uma diferença em relação ao campo
 * que existia antes. A URL do agente carrega o `?secret=` dentro dela, e o
 * `GET /settings` devolve tudo para qualquer usuário logado: enquanto o valor
 * morou em `Settings`, qualquer atendente conseguia o segredo que fala com o
 * agente em nome da empresa. Aqui a rota é própria, e fica fechada.
 */
const somenteAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const webhooks = await ListAutomationWebhooksService(companyId);

  return res.status(200).json(webhooks);
};

export const update = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const { webhooks } = req.body;

  const salvos = await SaveAutomationWebhooksService(companyId, webhooks || []);

  return res.status(200).json(salvos);
};
