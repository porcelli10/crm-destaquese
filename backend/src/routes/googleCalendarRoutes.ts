import express from "express";
import isAuth from "../middleware/isAuth";

import * as GoogleCalendarController from "../controllers/GoogleCalendarController";

const googleCalendarRoutes = express.Router();

// Está conectado? A qual conta? (a tela de Agendamentos pergunta ao abrir)
googleCalendarRoutes.get(
  "/google-calendar/status",
  isAuth,
  GoogleCalendarController.status
);

// URL da tela de consentimento, para o frontend abrir num popup. Só admin.
googleCalendarRoutes.get(
  "/google-calendar/auth-url",
  isAuth,
  GoogleCalendarController.authUrl
);

/**
 * SEM isAuth, e tem de continuar assim: quem chega aqui é o navegador
 * redirecionado pelo Google, que não manda o cabeçalho de sessão. A empresa vem
 * do `state` assinado — é ele que faz o papel da autenticação nesta rota.
 *
 * Este caminho é o que vai no "URI de redirecionamento autorizado" do Google
 * Cloud: https://api2.destaqueseagora.com.br/google-calendar/callback
 */
googleCalendarRoutes.get(
  "/google-calendar/callback",
  GoogleCalendarController.callback
);

// Quais agendas a conta conectada enxerga, para o admin escolher.
googleCalendarRoutes.get(
  "/google-calendar/calendars",
  isAuth,
  GoogleCalendarController.calendars
);

// Troca a agenda que alimenta a tela.
googleCalendarRoutes.put(
  "/google-calendar/calendar",
  isAuth,
  GoogleCalendarController.chooseCalendar
);

googleCalendarRoutes.get(
  "/google-calendar/events",
  isAuth,
  GoogleCalendarController.events
);

googleCalendarRoutes.delete(
  "/google-calendar",
  isAuth,
  GoogleCalendarController.remove
);

export default googleCalendarRoutes;
