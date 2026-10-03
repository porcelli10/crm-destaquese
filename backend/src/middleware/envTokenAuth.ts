import { Request, Response, NextFunction } from "express";

import AppError from "../errors/AppError";

type TokenPayload = {
  token: string | undefined;
};

const envTokenAuth = (
  req: Request,
  res: Response,
  next: NextFunction
): void => {
  try {
    const { token: bodyToken } = req.body as TokenPayload;
    const { token: queryToken } = req.query as TokenPayload;

    // Sem ENV_TOKEN no ambiente a comparação era `undefined === undefined`:
    // bastava NÃO mandar token para passar. Sem segredo, a rota fica fechada.
    const esperado = process.env.ENV_TOKEN;

    if (esperado && queryToken === esperado) {
      return next();
    }

    if (esperado && bodyToken === esperado) {
      return next();
    }
  } catch (e) {
    console.log(e);
  }

  throw new AppError("Token inválido", 403);
};

export default envTokenAuth;
