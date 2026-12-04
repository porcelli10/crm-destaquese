import { verify } from "jsonwebtoken";
import { Request, Response, NextFunction } from "express";
import { logger } from "../utils/logger";
import AppError from "../errors/AppError";
import authConfig from "../config/auth";
import { requisicaoPermitidaNaVisita } from "../helpers/visitaSomenteLeitura";
import {
  empresaEstaPausada,
  ERRO_EMPRESA_PAUSADA
} from "../helpers/empresaPausada";

interface TokenPayload {
  id: string;
  username: string;
  profile: string;
  companyId: number;
  somenteLeitura?: boolean;
  visitaEdicao?: boolean;
  visitante?: number;
  iat: number;
  exp: number;
}

const isAuth = async (
  req: Request,
  res: Response,
  next: NextFunction
): Promise<void> => {
  const authHeader = req.headers.authorization;

  if (!authHeader) {
    throw new AppError("ERR_SESSION_EXPIRED", 401);
  }

  const [, token] = authHeader.split(" ");

  try {
    const decoded = verify(token, authConfig.secret);
    const { id, profile, companyId, somenteLeitura, visitaEdicao, visitante } =
      decoded as TokenPayload;
    req.user = {
      id,
      profile,
      companyId,
      ...(somenteLeitura ? { somenteLeitura: true } : {}),
      ...(visitaEdicao ? { visitaEdicao: true, visitante: Number(visitante) } : {})
    };
  } catch (err) {
    throw new AppError("Invalid token. We'll try to assign a new one on next request", 403 );
  }

  // Fora do `try`: o 403 abaixo NÃO é token inválido, e o frontend só renova e
  // desloga quando a mensagem começa com "Invalid token".
  if (
    req.user.somenteLeitura &&
    !requisicaoPermitidaNaVisita(req.method, req.originalUrl)
  ) {
    throw new AppError("ERR_VISITA_SOMENTE_LEITURA", 403);
  }

  // Empresa pausada: a sessão aberta cai na próxima requisição. A visita
  // somente leitura do super-admin continua valendo (é como ele confere a
  // empresa pausada).
  if (
    !req.user.somenteLeitura &&
    !req.user.visitaEdicao &&
    (await empresaEstaPausada(companyIdDoToken(req)))
  ) {
    throw new AppError(ERRO_EMPRESA_PAUSADA, 403);
  }

  return next();
};

function companyIdDoToken(req: Request): number {
  return Number(req.user?.companyId);
}

export default isAuth;
