import express from "express";
import isAuth from "../middleware/isAuth";

import * as LeadOriginController from "../controllers/LeadOriginController";

const leadOriginRoutes = express.Router();

/**
 * As rotas de nome fixo vêm ANTES de qualquer `/:id` — a armadilha já
 * documentada em "notifications", "logo" e "board".
 */

// As frases que parecem marcador e ainda não foram decididas.
leadOriginRoutes.get(
  "/lead-origins/suggestions",
  isAuth,
  LeadOriginController.sugestoes
);

// O funil da landing: cliques registrados, quantos viraram conversa.
leadOriginRoutes.get("/lead-origins/clicks", isAuth, LeadOriginController.cliques);

// As regras já decididas, com quantos atendimentos cada uma explica.
leadOriginRoutes.get("/lead-origins", isAuth, LeadOriginController.index);

// Confirmar ou ignorar uma frase. Confirmar aplica ao histórico na hora.
leadOriginRoutes.post("/lead-origins", isAuth, LeadOriginController.store);

leadOriginRoutes.post(
  "/lead-origins/:ruleId/reapply",
  isAuth,
  LeadOriginController.reaplicar
);

leadOriginRoutes.delete(
  "/lead-origins/:ruleId",
  isAuth,
  LeadOriginController.remove
);

export default leadOriginRoutes;
