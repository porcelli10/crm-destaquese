import express from "express";
import isAuth from "../middleware/isAuth";
import * as TicketParticipantController from "../controllers/TicketParticipantController";

const ticketParticipantRoutes = express.Router();

ticketParticipantRoutes.get(
  "/tickets/:ticketId/participants",
  isAuth,
  TicketParticipantController.index
);
ticketParticipantRoutes.post(
  "/tickets/:ticketId/participants",
  isAuth,
  TicketParticipantController.store
);
ticketParticipantRoutes.delete(
  "/tickets/:ticketId/participants/:userId",
  isAuth,
  TicketParticipantController.remove
);

export default ticketParticipantRoutes;
