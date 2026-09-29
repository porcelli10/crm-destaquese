import express from "express";

import isAuth from "../middleware/isAuth";
import * as VoipController from "../controllers/VoipController";

const voipRoutes = express.Router();

/* A conta de telefonia da loja (admin). Prefixo próprio: nada vira `:id`. */
voipRoutes.get("/voip/integration", isAuth, VoipController.mostrar);
voipRoutes.put("/voip/integration", isAuth, VoipController.salvar);
voipRoutes.delete("/voip/integration", isAuth, VoipController.remover);
voipRoutes.post("/voip/integration/test", isAuth, VoipController.testar);

/* Para desenhar o botão Ligar — qualquer usuário logado. */
voipRoutes.get("/voip/status", isAuth, VoipController.situacao);

/* O botão Ligar do card, dos detalhes e do menu ⋮ — uma rota só. */
voipRoutes.post("/tickets/:ticketId/call", isAuth, VoipController.ligar);

/* A ligação, para o marcador da conversa (duração e gravação). */
voipRoutes.get("/calls/:callId", isAuth, VoipController.mostrarLigacao);

/* O áudio da gravação, repassado do provedor (só abre com a chave da loja). */
voipRoutes.get("/calls/:callId/recording", isAuth, VoipController.ouvirGravacao);

/*
 * O aviso de status do provedor — PÚBLICO, protegido pelo token da empresa.
 * O nome do provedor fica no caminho porque o formato do corpo é dele.
 */
voipRoutes.post("/public/voip/:provider/:token", VoipController.aviso);

export default voipRoutes;
