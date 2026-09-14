import express from "express";

const healthRoutes = express.Router();

/*
 * `GET /health` — responde 200 assim que o Express está escutando.
 *
 * Existe por causa do DEPLOY sem parada: o serviço no Swarm roda com
 * `update_order: start-first` e um healthcheck que bate aqui. Sem uma rota que
 * responda 2xx, o Swarm considera o container novo "pronto" no instante em que
 * o processo nasce — antes das migrations e do `listen` —, para o antigo, e o
 * painel fica ~30 s sem backend a cada subida (era assim até 2026-09-14).
 *
 * Não passa por `isAuth` de propósito: quem chama é o Docker, de dentro do
 * container. Não devolve nada além do `ok` — versão, uptime ou nome de host
 * aqui seriam informação de graça para quem varre a API.
 */
healthRoutes.get("/health", (_req, res) => res.status(200).json({ ok: true }));

export default healthRoutes;
