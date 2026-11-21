import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { logger } from "../utils/logger";
import Company from "../models/Company";
import Queue from "../models/Queue";
import User from "../models/User";
import ShowUserService from "../services/UserServices/ShowUserService";
import { SerializeUser } from "../helpers/SerializeUser";
import { createVisitToken } from "../helpers/CreateTokens";

/**
 * O usuário como a tela o enxerga DENTRO da empresa visitada: o mesmo super,
 * com a empresa e as filas da visitada no lugar das dele. A tela lê
 * `user.companyId` e `user.company` em muitos pontos, e deixá-los apontando para
 * a empresa de origem faria cada tela perguntar pela empresa errada.
 */
const usuarioNaVisita = async (userId: number | string, empresaId: number) => {
  const user = await ShowUserService(userId);
  const [empresa, filas] = await Promise.all([
    Company.findByPk(empresaId, { attributes: ["id", "name"] }),
    Queue.findAll({
      where: { companyId: empresaId },
      attributes: ["id", "name", "color"]
    })
  ]);

  return {
    ...(await SerializeUser(user)),
    companyId: empresaId,
    company: empresa,
    queues: filas
  };
};

/**
 * `POST /companies/:id/visitar` — só super (conferido no banco pelo `isSuper`).
 *
 * Devolve um token de leitura da empresa pedida. Fica no log, porque é acesso a
 * dado de cliente: quem entrou, em qual empresa e quando.
 */
export const entrar = async (req: Request, res: Response): Promise<Response> => {
  const empresaId = Number(req.params.id);

  if (!Number.isInteger(empresaId) || empresaId <= 0) {
    throw new AppError("ERR_NO_COMPANY_FOUND", 404);
  }

  const [empresa, super_, adminDaEmpresa] = await Promise.all([
    Company.findByPk(empresaId, { attributes: ["id", "name", "email"] }),
    User.findByPk(req.user.id),
    // O login do cliente é o e-mail do USUÁRIO admin, não o do cadastro da
    // empresa: os dois nascem iguais, mas editar a empresa não mexe no usuário.
    User.findOne({
      where: { companyId: empresaId, profile: "admin" },
      attributes: ["email"],
      order: [["id", "ASC"]]
    })
  ]);

  if (!empresa) throw new AppError("ERR_NO_COMPANY_FOUND", 404);

  logger.warn(
    `[visita] super ${super_.id} (${super_.email}) entrou em modo leitura na empresa ${empresa.id} (${empresa.name})`
  );

  return res.json({
    token: createVisitToken(super_, empresa.id),
    user: await usuarioNaVisita(super_.id, empresa.id),
    empresaOrigem: super_.companyId,
    emailLogin: adminDaEmpresa?.email || empresa.email || null
  });
};

/**
 * `GET /auth/visita` — o usuário da sessão atual, já ajustado para a empresa
 * do token. A tela o usa ao recarregar a página durante uma visita, no lugar do
 * `/auth/refresh_token` (que devolveria a empresa de origem).
 */
export const atual = async (req: Request, res: Response): Promise<Response> => {
  if (!req.user.somenteLeitura) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return res.json({
    user: await usuarioNaVisita(req.user.id, req.user.companyId)
  });
};
