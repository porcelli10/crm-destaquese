import express from "express";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import * as OsApiController from "../controllers/OsApiController";

const osApiRoutes = express.Router();

/*
 * A rota do AGENTE para consultar O.S. — a única que ele precisa conhecer.
 * Onde ela procura (CRM ou InforOS) é escolha da empresa. Separada de
 * `/api/service-orders` (a consulta direta ao InforOS, em `maposRoutes`),
 * que continua existindo e intocada para quem já a chama.
 */
osApiRoutes.get("/api/os", tokenAuth, OsApiController.consultarViaApi);
// O agente cadastra o cliente e abre a O.S. no GestãoClick (2026-10-20). Só
// valem com "Abrir O.S. pelo agente" ligado na integração.
osApiRoutes.post("/api/os/cliente", tokenAuth, OsApiController.cadastrarClienteViaApi);
osApiRoutes.post("/api/os", tokenAuth, OsApiController.abrirViaApi);
// Abre a O.S. NATIVA do CRM (ServiceOrders). Só com a flag `criarOsPeloAgente`
// ligada na empresa.
osApiRoutes.post("/api/os/crm", tokenAuth, OsApiController.abrirNativaViaApi);
osApiRoutes.get("/api/os/preco", tokenAuth, OsApiController.precoViaApi);

/* A escolha da fonte, no painel. Só admin. */
osApiRoutes.get("/os-consulta/fonte", isAuth, OsApiController.fonte);
osApiRoutes.put("/os-consulta/fonte", isAuth, OsApiController.gravarFonte);

export default osApiRoutes;
