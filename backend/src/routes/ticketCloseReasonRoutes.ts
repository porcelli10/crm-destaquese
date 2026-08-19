import express from "express";
import isAuth from "../middleware/isAuth";

import * as TicketCloseReasonController from "../controllers/TicketCloseReasonController";

const ticketCloseReasonRoutes = express.Router();

// Rota de nome fixo ANTES de qualquer `/:id` — a armadilha já documentada em
// "notifications", "logo" e "board".
ticketCloseReasonRoutes.post(
  "/ticket-close-reasons/seed",
  isAuth,
  TicketCloseReasonController.seed
);

ticketCloseReasonRoutes.get(
  "/ticket-close-reasons",
  isAuth,
  TicketCloseReasonController.index
);

ticketCloseReasonRoutes.post(
  "/ticket-close-reasons",
  isAuth,
  TicketCloseReasonController.store
);

ticketCloseReasonRoutes.put(
  "/ticket-close-reasons/:reasonId",
  isAuth,
  TicketCloseReasonController.update
);

// Desativa. Não existe apagar de verdade — ver o serviço.
ticketCloseReasonRoutes.delete(
  "/ticket-close-reasons/:reasonId",
  isAuth,
  TicketCloseReasonController.remove
);

export default ticketCloseReasonRoutes;
