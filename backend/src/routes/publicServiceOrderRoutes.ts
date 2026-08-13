import express from "express";

import * as PublicServiceOrderController from "../controllers/PublicServiceOrderController";

const publicServiceOrderRoutes = express.Router();

/*
 * NÃO passa por `isAuth`, e tem de continuar assim: quem abre é o cliente da
 * loja, sem login. A proteção é o token da URL — 128 bits, não enumerável — e
 * o fato de a resposta ser montada campo a campo.
 *
 * O prefixo `/public` existe para deixar isso óbvio na leitura das rotas: tudo
 * que estiver aqui é acessível por qualquer pessoa com o endereço.
 */
publicServiceOrderRoutes.get(
  "/public/service-orders/:token",
  PublicServiceOrderController.show
);

publicServiceOrderRoutes.post(
  "/public/service-orders/:token/decision",
  PublicServiceOrderController.decide
);

export default publicServiceOrderRoutes;
