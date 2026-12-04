import express from "express";
import isAuth from "../middleware/isAuth";
import isSuper from "../middleware/isSuper";

import * as CompanyController from "../controllers/CompanyController";
import * as VisitaController from "../controllers/VisitaController";

const companyRoutes = express.Router();

companyRoutes.get("/companies/list", isAuth, isSuper, CompanyController.list);
companyRoutes.get("/companies", isAuth, isSuper, CompanyController.index);
companyRoutes.get("/companies/:id", isAuth, CompanyController.show);
companyRoutes.post("/companies", isAuth, isSuper, CompanyController.store);
companyRoutes.post("/companies/:id/visitar", isAuth, isSuper, VisitaController.entrar);
// Senha temporária para o admin da empresa (só super). A senha do cliente nunca é lida.
companyRoutes.post("/companies/:id/reset-password", isAuth, isSuper, VisitaController.redefinirSenha);
companyRoutes.put("/companies/:id", isAuth, isSuper, CompanyController.update);
companyRoutes.put("/companies/:id/schedules",isAuth,CompanyController.updateSchedules);
companyRoutes.delete("/companies/:id", isAuth, isSuper, CompanyController.remove);
// O autocadastro público (`POST /companies/cadastro`) foi FECHADO em 2026-10-03:
// qualquer anônimo criava uma empresa escolhendo plano, vencimento e status.
// Empresa nova nasce só pelo super, em `POST /companies`.

// Rota para listar o plano da empresa
companyRoutes.get("/companies/listPlan/:id", isAuth, CompanyController.listPlan);
companyRoutes.get("/companiesPlan", isAuth, CompanyController.indexPlan);

export default companyRoutes;
