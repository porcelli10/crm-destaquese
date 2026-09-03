import express from "express";
import isAuth from "../middleware/isAuth";

import * as TicketDistributionController from "../controllers/TicketDistributionController";

const ticketDistributionRoutes = express.Router();

ticketDistributionRoutes.get(
  "/ticket-distribution",
  isAuth,
  TicketDistributionController.index
);

// PUT e não POST: a tela manda a lista INTEIRA, que substitui a anterior.
ticketDistributionRoutes.put(
  "/ticket-distribution",
  isAuth,
  TicketDistributionController.update
);

// Antes de qualquer rota com parâmetro nesta família, se um dia houver:
// "reset" viraria um id — a armadilha de "notifications", "logo", "board",
// "spins" e "painel".
ticketDistributionRoutes.post(
  "/ticket-distribution/reset",
  isAuth,
  TicketDistributionController.reset
);

export default ticketDistributionRoutes;
