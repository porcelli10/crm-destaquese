import express from "express";
import isAuth from "../middleware/isAuth";

import * as TicketController from "../controllers/TicketController";
import * as ReiniciarTesteController from "../controllers/ReiniciarTesteController";
import * as PresencaController from "../controllers/PresencaController";

const ticketRoutes = express.Router();

ticketRoutes.get("/tickets", isAuth, TicketController.index);

// Antes de "/tickets/:ticketId" não precisa (o sufixo /pdf já distingue),
// mas fica junto do show por serem a mesma leitura do atendimento.
ticketRoutes.get(
  "/tickets/:ticketId/pdf",
  isAuth,
  TicketController.exportarPdf
);

// Antes de "/tickets/:ticketId" não precisa (o sufixo /events já distingue),
// mas fica junto do show e do pdf por serem a mesma leitura do atendimento.
ticketRoutes.post(
  "/tickets/:ticketId/unread",
  isAuth,
  TicketController.marcarComoNaoLido
);

ticketRoutes.post(
  "/tickets/:ticketId/read",
  isAuth,
  TicketController.marcarComoLida
);

ticketRoutes.get(
  "/tickets/:ticketId/events",
  isAuth,
  TicketController.events
);

// "painel" precisa vir ANTES de "/tickets/:ticketId", senão a palavra vira
// um id — a mesma armadilha já documentada em "notifications", "logo" e
// "board".
ticketRoutes.get("/tickets/painel", isAuth, TicketController.painel);
// Contador de conversas sem resposta da barra superior (2026-12-03). Antes de "/tickets/:ticketId".
ticketRoutes.get("/tickets/sem-resposta", isAuth, TicketController.semResposta);

ticketRoutes.get("/tickets/:ticketId", isAuth, TicketController.show);

ticketRoutes.get("/ticket/kanban", isAuth, TicketController.kanban);

ticketRoutes.get("/tickets/u/:uuid", isAuth, TicketController.showFromUUID);

ticketRoutes.post("/tickets", isAuth, TicketController.store);

ticketRoutes.post("/kanban/cards", isAuth, TicketController.kanbanCard);

ticketRoutes.get("/kanban/tickets/:ticketId/value-history", isAuth, TicketController.kanbanValueHistory);
ticketRoutes.put("/kanban/tickets/:ticketId/value", isAuth, TicketController.setKanbanValue);
ticketRoutes.delete("/kanban/tickets/:ticketId/value-history/:historyId", isAuth, TicketController.desfazerVendaNova);

ticketRoutes.put("/kanban/tickets/:ticketId/column", isAuth, TicketController.setKanbanColumn);
// Botão "Registrar presença" do card em agendamento (02/12/2026).
ticketRoutes.post("/kanban/tickets/:ticketId/presence", isAuth, PresencaController.registrar);
ticketRoutes.put("/kanban/tickets/:ticketId/sale-channel", isAuth, TicketController.setSaleChannel);
// Mensalidade × pagamento único — só onde a empresa ligou (Settings.salesValueKind).
ticketRoutes.put("/kanban/tickets/:ticketId/value-kind", isAuth, TicketController.setValueKind);
// De onde o lead veio, dito à mão — o canal (a conexão) continua só leitura.
ticketRoutes.put("/kanban/tickets/:ticketId/lead-source", isAuth, TicketController.setLeadSource);
// Renomear o contato do card (o NÚMERO continua só leitura).
ticketRoutes.put("/kanban/tickets/:ticketId/contact-name", isAuth, TicketController.setContactName);

// "lote" antes de qualquer "/kanban/tickets/:ticketId" — a armadilha de
// "notifications", "logo", "board" e "painel".
ticketRoutes.post("/kanban/tickets/lote", isAuth, TicketController.kanbanLote);

ticketRoutes.get(
  "/kanban/tickets/:ticketId/conversion",
  isAuth,
  TicketController.conversionStatus
);

ticketRoutes.put("/tickets/:ticketId", isAuth, TicketController.update);

ticketRoutes.delete("/tickets/:ticketId", isAuth, TicketController.remove);

// "Testar como cliente novo" (menu ⋮, só admin): zera o agente de IA e apaga os
// atendimentos do contato — a próxima mensagem entra como lead novo (2026-10-29).
ticketRoutes.post(
  "/tickets/:ticketId/reiniciar-teste",
  isAuth,
  ReiniciarTesteController.reiniciar
);

export default ticketRoutes;
