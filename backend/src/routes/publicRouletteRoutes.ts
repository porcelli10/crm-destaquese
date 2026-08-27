import express from "express";

import * as PublicRouletteController from "../controllers/PublicRouletteController";

const publicRouletteRoutes = express.Router();

/*
 * NÃO passa por `isAuth`, e tem de continuar assim: quem abre é o cliente da
 * loja, com o celular, depois de escanear um QR code colado no balcão. Ele não
 * tem sessão no CRM e nunca vai ter.
 *
 * A proteção é o TOKEN da campanha — 128 bits, não enumerável — e o fato de a
 * resposta ser montada campo a campo, por inclusão.
 *
 * O prefixo `/public` existe para deixar isso óbvio na leitura das rotas: tudo
 * que estiver aqui é alcançável por qualquer pessoa com o endereço.
 *
 * ## Sem CORS próprio, ao contrário de `/public/clique`
 *
 * Lá a origem é o SITE DO CLIENTE, que muda a cada empresa e não dá para
 * listar. Aqui quem chama é a nossa própria página (`/roleta/:token`, servida
 * pelo mesmo domínio do painel), então o CORS global preso ao `FRONTEND_URL`
 * já cobre — e abrir para qualquer origem daria a qualquer site a capacidade
 * de criar contatos e cards no funil de uma empresa.
 */
publicRouletteRoutes.get(
  "/public/roulette/:token",
  PublicRouletteController.show
);

publicRouletteRoutes.post(
  "/public/roulette/:token/spin",
  PublicRouletteController.spin
);

export default publicRouletteRoutes;
