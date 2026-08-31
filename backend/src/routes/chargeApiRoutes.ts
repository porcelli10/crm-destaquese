import express from "express";
import tokenAuth from "../middleware/tokenAuth";

import * as ChargeApiController from "../controllers/ChargeApiController";

const chargeApiRoutes = express.Router();

/*
 * A API de cobranças para o sistema de gestão do cliente.
 *
 * Prefixo `/api` e `tokenAuth` (Bearer = token da CONEXÃO), como
 * `/api/products/search`, `/api/kanban/lead` e `/api/reports/summary`.
 *
 * **Nome fixo antes do resto.** `/api/charges/history` e `/api/charges/settle`
 * vêm antes de qualquer coisa com parâmetro na URL — a armadilha já
 * documentada em "notifications", "logo", "board", "painel" e "spins".
 *
 * Na prática ela não pode nem aparecer aqui: `tokenAuth` **substitui o
 * `req.params` inteiro** por `{ whatsappId }`, então um `/api/charges/:id`
 * perderia o `:id` antes do controller. É por isso que o id da cobrança vem em
 * `?id=` na consulta e no corpo na baixa, e não da URL.
 */
chargeApiRoutes.get(
  "/api/charges/history",
  tokenAuth,
  ChargeApiController.history
);

chargeApiRoutes.post(
  "/api/charges/settle",
  tokenAuth,
  ChargeApiController.settle
);

chargeApiRoutes.get("/api/charges", tokenAuth, ChargeApiController.index);

chargeApiRoutes.post("/api/charges", tokenAuth, ChargeApiController.store);

export default chargeApiRoutes;
