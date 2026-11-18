import { Router } from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import uploadConfig from "../config/upload";
import tokenAuth from "../middleware/tokenAuth";

import * as MessageController from "../controllers/MessageController";

const messageRoutes = Router();

const upload = multer(uploadConfig);

messageRoutes.get("/messages/:ticketId/search", isAuth, MessageController.buscar);
// Várias fotos da conversa num .zip (o "baixar todas" do WhatsApp Web).
messageRoutes.get("/messages/:ticketId/media-zip", isAuth, MessageController.baixarMidias);
messageRoutes.get("/messages/:ticketId", isAuth, MessageController.index);
messageRoutes.post("/messages/:ticketId", isAuth, upload.array("medias"), MessageController.store);
messageRoutes.delete("/messages/:messageId", isAuth, MessageController.remove);
// Editar mensagem enviada — só no canal uazapi (a API oficial não permite).
messageRoutes.put("/messages/:messageId", isAuth, MessageController.editar);
messageRoutes.post("/api/messages/send", tokenAuth, upload.array("medias"), MessageController.send);

// Transcrição do áudio, sob demanda. Vem DEPOIS de "/messages/:ticketId"
// porque tem um segmento a mais e não colide com ele.
messageRoutes.get(
  "/messages-transcription/config",
  isAuth,
  MessageController.transcricaoConfig
);

messageRoutes.post(
  "/messages/:messageId/transcription",
  isAuth,
  MessageController.transcrever
);

// Reagir a uma mensagem pelo painel. Mesmo formato da transcrição: um
// segmento a mais, então não colide com "/messages/:ticketId".
messageRoutes.post(
  "/messages/:messageId/reaction",
  isAuth,
  MessageController.reagir
);

// Encaminha uma mensagem para até 5 contatos. Ver EncaminharMensagemService:
// reenvia o conteúdo pela conversa mais recente de cada contato.
messageRoutes.post(
  "/messages/:messageId/forward",
  isAuth,
  MessageController.encaminhar
);

// Envia uma localização. Ver EnviarLocalizacaoService: só canal oficial, e a
// Meta recebe ANTES de o CRM gravar.
messageRoutes.post(
  "/messages/:ticketId/location",
  isAuth,
  MessageController.enviarLocalizacao
);

export default messageRoutes;
