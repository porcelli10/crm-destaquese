import { Request, Response, NextFunction } from "express";

import AppError from "../errors/AppError";
import { buscarPorTokenDeEntrada } from "../services/StockServices/StockIntegrationService";

/**
 * Autentica quem EMPURRA estoque para dentro do CRM.
 *
 * O token vem no `Authorization: Bearer`, como no `tokenAuth` das rotas do
 * agente de IA — a diferença é o que ele resolve: lá a conexão do WhatsApp,
 * aqui a integração de estoque da empresa. É ele quem diz de qual empresa é o
 * envio; o corpo não informa `companyId` e não deve informar, porque um número
 * trocado gravaria o catálogo de uma loja em cima do de outra.
 *
 * ## A integração desligada responde 403, não 401
 *
 * São duas conversas diferentes com quem opera: 401 é "esse token não existe,
 * gere outro"; 403 é "o token está certo, ligue a integração na tela". Um
 * código só para os dois casos mandaria alguém rotacionar credencial para
 * resolver uma chave desligada.
 */
const stockPushAuth = async (
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> => {
  const token = (req.headers.authorization || "")
    .replace("Bearer ", "")
    .trim();

  // Guard: token vazio casaria com qualquer linha cuja coluna esteja em
  // branco. Mesma armadilha já documentada no `tokenAuth`.
  if (!token) {
    throw new AppError("Acesso não permitido", 401);
  }

  const integracao = await buscarPorTokenDeEntrada(token);

  if (!integracao) {
    throw new AppError("Acesso não permitido", 401);
  }

  if (!integracao.active) {
    throw new AppError(
      "A integração de envio de estoque está desligada nesta empresa.",
      403
    );
  }

  req.stockIntegration = integracao;

  return next();
};

export default stockPushAuth;
