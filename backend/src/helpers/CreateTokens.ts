import { sign } from "jsonwebtoken";
import authConfig from "../config/auth";
import User from "../models/User";

export const createAccessToken = (user: User): string => {
  const { secret, expiresIn } = authConfig;

  return sign(
    {
      usarname: user.name,
      profile: user.profile,
      id: user.id,
      companyId: user.companyId
    },
    secret,
    {
      expiresIn
    }
  );
};

/**
 * Token de VISITA: o super-admin lendo outra empresa.
 *
 * Mantém o `id` e o perfil do próprio super (ele não existe na empresa
 * visitada) e troca só o `companyId`. `somenteLeitura` é o que o `isAuth`
 * respeita para barrar qualquer escrita. Vida curta, e sem refresh: a renovação
 * (`/auth/refresh_token`) devolveria o token da empresa de origem e a pessoa
 * sairia da visita sem perceber.
 */
export const createVisitToken = (user: User, empresaId: number): string => {
  const { secret } = authConfig;

  return sign(
    {
      usarname: user.name,
      profile: user.profile,
      id: user.id,
      companyId: empresaId,
      somenteLeitura: true,
      empresaOrigem: user.companyId
    },
    secret,
    { expiresIn: "4h" }
  );
};

export const createRefreshToken =(user: User): string => {
  const { refreshSecret, refreshExpiresIn } = authConfig;

  return sign(
    { id: user.id, tokenVersion: user.tokenVersion, companyId: user.companyId },
    refreshSecret,
    {
      expiresIn: refreshExpiresIn
    }
  );
};
