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

/**
 * Token de VISITA COM EDIÇÃO (2026-12-04): o super-admin age DENTRO da empresa
 * do cliente como o usuário admin dela — o `id` é o do admin do cliente, que
 * existe lá; assim mensagens, aceites e comissões ficam com um dono que a
 * empresa conhece (a visita só leitura usa o id do super, que não existe lá, e
 * por isso não pode escrever). `visitante` guarda quem é o super, para o log.
 * Vida curta e sem refresh, como a visita de leitura.
 */
export const createVisitEditToken = (
  superUser: User,
  adminDaEmpresa: User,
  empresaId: number
): string => {
  const { secret } = authConfig;

  return sign(
    {
      usarname: adminDaEmpresa.name,
      profile: "admin",
      id: adminDaEmpresa.id,
      companyId: empresaId,
      visitaEdicao: true,
      visitante: superUser.id,
      empresaOrigem: superUser.companyId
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
