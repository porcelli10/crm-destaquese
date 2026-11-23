import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";

import * as ReportController from "../controllers/ReportController";

const reportRoutes = express.Router();

reportRoutes.get("/reports/tickets", isAuth, ReportController.tickets);

reportRoutes.get("/reports/campaigns", isAuth, ReportController.campaigns);

reportRoutes.get("/reports/pages", isAuth, ReportController.pages);

reportRoutes.get("/reports/margin", isAuth, ReportController.margin);

reportRoutes.get(
  "/reports/satisfaction",
  isAuth,
  ReportController.satisfaction
);

// Relatório de vendedores, dia a dia. Admin vê todos; os demais, a própria linha.
reportRoutes.get("/reports/sellers", isAuth, ReportController.sellers);

// Fechamentos do mês: a primeira entrada de cada card na coluna de fechamento,
// com valor e tipo — o número que sobrevive ao card mudar de funil (26/10/2026).
reportRoutes.get("/reports/closings", isAuth, ReportController.closings);

// Orçamentos enviados pelo Kanban e o retorno de cada um (23/11/2026).
reportRoutes.get("/reports/budgets", isAuth, ReportController.budgets);
reportRoutes.post("/reports/budgets/:ticketId/decision", isAuth, ReportController.budgetDecision);

/*
 * API externa: o resumo dos relatorios, para o agente de IA / n8n / BI.
 *
 * Prefixo `/api` e `tokenAuth`, como as outras rotas externas. Ela fica
 * DEPOIS das de nome fixo acima e nao tem parametro na URL — nao ha a
 * armadilha de "notifications"/"board" virarem id aqui, mas se um dia entrar
 * um `/api/reports/:algo`, ele vai depois deste.
 */
reportRoutes.get(
  "/api/reports/summary",
  tokenAuth,
  ReportController.summaryViaApi
);

// Os fechamentos do mês para o Sistema Financeiro da Destaque-se (26/10/2026).
reportRoutes.get(
  "/api/reports/closings",
  tokenAuth,
  ReportController.closingsViaApi
);

// Leads de tráfego pago da janela (relatório diário do Rafael, 14/10/2026).
reportRoutes.get(
  "/api/reports/leads-trafego",
  tokenAuth,
  ReportController.leadsDeTrafegoViaApi
);

export default reportRoutes;
