import express from "express";

import * as PublicSmsWebhookController from "../controllers/PublicSmsWebhookController";

const publicSmsWebhookRoutes = express.Router();

/*
 * NÃO passa por `isAuth`, e tem de continuar assim: quem chama é o servidor do
 * provedor de SMS, que não tem — nem pode ter — sessão no CRM.
 *
 * A proteção é o TOKEN da empresa: 128 bits, não enumerável, gerado por
 * integração. O prefixo `/public` deixa explícito na leitura das rotas que
 * tudo aqui é alcançável por qualquer um com o endereço.
 *
 * ## Sem CORS próprio, ao contrário de `/public/clique`
 *
 * Lá quem chama é o NAVEGADOR de um visitante na landing page do cliente, e
 * por isso o CORS importa. Aqui quem chama é servidor, que não manda `Origin`
 * e não é barrado por CORS nenhum — abrir seria dar a qualquer página a
 * capacidade de forjar status de entrega.
 *
 * ## O caminho carrega o nome do provedor
 *
 * `/public/sms/dizparos/:token`, e não `/public/sms/:token`. O formato do
 * corpo é DELE — `type` numérico, `data.reference`, `webhook_event_id` —, e o
 * próximo provedor terá outro. Um endereço genérico obrigaria a adivinhar de
 * quem é o payload pelo formato, que é como se lê o corpo errado com
 * confiança.
 */
publicSmsWebhookRoutes.post(
  "/public/sms/dizparos/:token",
  PublicSmsWebhookController.dizparos
);

export default publicSmsWebhookRoutes;
