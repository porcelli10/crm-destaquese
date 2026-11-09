import { Request, Response, NextFunction } from "express";

import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import { ehTokenDeApi } from "../helpers/tokenDeApi";
import { resolverConexaoDoToken } from "../services/ApiTokenServices/ApiTokenService";
import {
  empresaEstaPausada,
  ERRO_EMPRESA_PAUSADA
} from "../helpers/empresaPausada";

/**
 * Autentica a API externa e entrega `req.params = { whatsappId }`.
 *
 * Aceita DOIS tipos de credencial no mesmo cabeçalho:
 *
 * | token | como se reconhece | vale por |
 * |---|---|---|
 * | da CONEXÃO (`Whatsapps.token`) | é um UUID | aquela conexão |
 * | de API (`ApiTokens`, aba API) | começa com `crm_` | a conexão amarrada, ou a padrão da empresa |
 *
 * Os dois terminam no mesmo `whatsappId`, e é isso que faz o segundo valer
 * para as 18 rotas externas sem que nenhum serviço precise saber qual dos
 * dois chegou — todos derivam a empresa de `Whatsapp.findByPk(whatsappId)`.
 *
 * **Isto SUBSTITUI o `req.params` inteiro.** Uma rota `/api/x/:id` perde o
 * `:id` antes do controller — por isso toda rota externa lê de `req.query`
 * ou do corpo, nunca da URL.
 */
const tokenAuth = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
  let companyId: number | null = null;
  try {
    const token = (req.headers.authorization || "").replace("Bearer ", "").trim();
    // Guard: token vazio casaria com qualquer conexão cujo token é "" no banco.
    if (!token) {
      throw new Error();
    }

    if (ehTokenDeApi(token)) {
      const resolvido = await resolverConexaoDoToken(token);
      if (!resolvido) {
        throw new Error();
      }
      req.params = { whatsappId: resolvido.whatsappId.toString() };
      companyId = resolvido.companyId;
    } else {

      const whatsapp = await Whatsapp.findOne({ where: { token } });
      if (whatsapp) {
        req.params = {
          whatsappId: whatsapp.id.toString()
        };
        companyId = whatsapp.companyId;
      } else {
        throw new Error();
      }
    }
  } catch (err) {
    throw new AppError(
      "Acesso não permitido",
      401
    );
  }

  // Fora do `try`: o catch acima transformaria isto num 401 "Acesso não
  // permitido", e o agente leria como token errado. Empresa pausada não usa a
  // API externa — é o que cala o agente de IA e as integrações dela.
  if (await empresaEstaPausada(companyId)) {
    throw new AppError(ERRO_EMPRESA_PAUSADA, 403);
  }

  return next();
};

export default tokenAuth;
