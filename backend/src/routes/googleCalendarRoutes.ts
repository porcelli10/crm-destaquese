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

/*
 * Tela central da Empresa 1: o super-admin atribui a agenda de CADA empresa
 * de um lugar só. A permissão (super / admin da Empresa 1) é conferida no
 * controller (`exigirSuper`), não aqui. O admin comum de uma empresa não
 * alcança nenhuma destas — é o que impede um cliente de ver/escolher a agenda
 * de outro.
 */
googleCalendarRoutes.get(
  "/google-calendar/admin/companies",
  isAuth,
  GoogleCalendarController.adminCompanies
);

googleCalendarRoutes.get(
  "/google-calendar/admin/companies/:companyId/calendars",
  isAuth,
  GoogleCalendarController.adminCalendars
);

googleCalendarRoutes.put(
  "/google-calendar/admin/companies/:companyId/calendar",
  isAuth,
  GoogleCalendarController.adminChooseCalendar
);

googleCalendarRoutes.get(
  "/google-calendar/events",
  isAuth,
  GoogleCalendarController.events
);

/*
 * Marcar, corrigir e desmarcar compromisso na agenda conectada.
 *
 * Sem `exigirAdmin`: quem combina o horário com o cliente é quem está na
 * conversa. A régua de admin continua valendo para conectar a agenda e para
 * trocar qual agenda é usada — isso é configuração, e está nas rotas acima.
 *
 * Não há guarda de empresa no `:eventId` porque não existe id de empresa nele:
 * a agenda em que se escreve vem SEMPRE da credencial da empresa do token,
 * nunca do que o chamador mandou. Um id de evento de outro cliente
 * simplesmente não existe na agenda desta empresa e volta 404.
 */
googleCalendarRoutes.post(
  "/google-calendar/events",
  isAuth,
  GoogleCalendarController.createEvent
);

googleCalendarRoutes.put(
  "/google-calendar/events/:eventId",
  isAuth,
  GoogleCalendarController.updateEvent
);

googleCalendarRoutes.delete(
  "/google-calendar/events/:eventId",
  isAuth,
  GoogleCalendarController.deleteEvent
);

googleCalendarRoutes.delete(
  "/google-calendar",
  isAuth,
  GoogleCalendarController.remove
);

export default googleCalendarRoutes;
