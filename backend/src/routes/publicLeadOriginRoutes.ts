import express from "express";
import cors from "cors";

import * as PublicLeadOriginController from "../controllers/PublicLeadOriginController";
import { SCRIPT_DA_LANDING } from "../helpers/scriptDaLanding";

const publicLeadOriginRoutes = express.Router();

/*
 * NÃO passa por `isAuth`: quem chama é o navegador de um visitante na landing
 * page do cliente, que não tem sessão nenhuma no CRM. Quem identifica a
 * empresa é a CHAVE na URL — 128 bits, não enumerável —, nunca o corpo do
 * POST. O prefixo `/public` deixa isso explícito na leitura das rotas.
 *
 * ## CORS próprio, e é seguro
 *
 * O CORS global está preso ao `FRONTEND_URL`, e tem de continuar assim. Aqui a
 * origem é o site do CLIENTE, que muda a cada empresa e não dá para listar.
 *
 * Liberar geral só é aceitável porque esta rota é uma via de mão única:
 * `credentials: false` (nenhum cookie do CRM viaja), ela só ESCREVE, não
 * devolve dado nenhum (204 sem corpo), e o que ela grava expira em 30 dias.
 * Não há nada aqui para um site de terceiro roubar.
 *
 * ## `text/plain` além de JSON, por causa do `sendBeacon`
 *
 * A página manda o clique e no mesmo instante navega para o `wa.me`. Um
 * `fetch` comum é CANCELADO por essa navegação e o clique se perde — a
 * `navigator.sendBeacon` existe exatamente para isso, e ela envia como
 * `text/plain`. Sem aceitar esse content-type, o corpo chegaria vazio e todo
 * clique viraria "campanha desconhecida", sem erro em lugar nenhum.
 */
publicLeadOriginRoutes.post(
  "/public/clique/:chave",
  cors({ origin: true, credentials: false }),
  express.text({ type: ["text/plain", "text/*"], limit: "8kb" }),
  PublicLeadOriginController.registrar
);

// O preflight, para quando a página usar `fetch` em vez de `sendBeacon`.
publicLeadOriginRoutes.options(
  "/public/clique/:chave",
  cors({ origin: true, credentials: false })
);

/*
 * O script que a landing carrega. Fica FORA de `/public`: o express.static
 * vem antes das rotas, e um arquivo enviado chamado "clique.js" passaria na
 * frente desta rota (e ainda baixaria como anexo). Cache curto: é ele que
 * leva uma correção a todas as landings depois de um deploy.
 */
publicLeadOriginRoutes.get("/landing/clique.js", (_req, res) => {
  res.setHeader("Content-Type", "application/javascript; charset=utf-8");
  res.setHeader("Cache-Control", "public, max-age=600");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Cross-Origin-Resource-Policy", "cross-origin");
  res.send(SCRIPT_DA_LANDING);
});

export default publicLeadOriginRoutes;
