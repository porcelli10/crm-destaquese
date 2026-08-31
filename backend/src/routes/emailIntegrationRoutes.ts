import express from "express";
import isAuth from "../middleware/isAuth";

import * as EmailIntegrationController from "../controllers/EmailIntegrationController";

const emailIntegrationRoutes = express.Router();

emailIntegrationRoutes.get(
  "/email-integration",
  isAuth,
  EmailIntegrationController.index
);

emailIntegrationRoutes.put(
  "/email-integration",
  isAuth,
  EmailIntegrationController.update
);

emailIntegrationRoutes.post(
  "/email-integration/test",
  isAuth,
  EmailIntegrationController.test
);

emailIntegrationRoutes.delete(
  "/email-integration",
  isAuth,
  EmailIntegrationController.remove
);

/*
 * O descadastro é PÚBLICO, e tem de continuar assim: quem chega nele é o
 * navegador de quem recebeu o e-mail, sem sessão nenhuma — como o callback do
 * Google e a página da roleta. Quem autoriza é a assinatura HMAC na URL.
 *
 * **POST além de GET** por causa do `List-Unsubscribe-Post` (RFC 8058): é ele
 * que faz o Gmail desenhar o botão nativo de cancelar inscrição, e o Gmail
 * chama por POST. Sem o POST, o botão do Gmail falha e a pessoa volta a ter
 * como única saída o botão de spam — que é o que derruba a reputação do
 * domínio da loja.
 */
emailIntegrationRoutes.get(
  "/public/email/descadastro",
  EmailIntegrationController.unsubscribe
);

emailIntegrationRoutes.post(
  "/public/email/descadastro",
  EmailIntegrationController.unsubscribe
);

export default emailIntegrationRoutes;
