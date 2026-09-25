import express from "express";
import isAuth from "../middleware/isAuth";

import * as TicketTagController from "../controllers/TicketTagController";

const ticketTagRoutes = express.Router();

ticketTagRoutes.put("/ticket-tags/:ticketId/:tagId", isAuth, TicketTagController.store);
// ANTES do "/ticket-tags/:ticketId": o Express casa a primeira rota que serve,
// e a de baixo (que limpa as COLUNAS, metade do arrastar do card) engoliria a
// de cima se viesse primeiro — não engole, porque tem um segmento a menos, mas
// deixar a mais específica na frente é o que impede a próxima mudança de
// inverter isso sem ninguém perceber.
ticketTagRoutes.delete("/ticket-tags/:ticketId/:tagId", isAuth, TicketTagController.removeOne);
ticketTagRoutes.delete("/ticket-tags/:ticketId", isAuth, TicketTagController.remove);

export default ticketTagRoutes;
