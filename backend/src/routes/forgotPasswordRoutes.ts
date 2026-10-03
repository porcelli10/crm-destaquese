import express from "express";
import isAuth from "../middleware/isAuth";
import rateLimiter from "../middleware/rateLimiter";
import * as ForgotController from "../controllers/ForgotController";
const forgotsRoutes = express.Router();
// Rotas públicas: sem limite, dava para disparar e-mails em massa e tentar
// códigos à vontade. Por IP, na mesma régua do login.
const limiteDeSenha = rateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyPrefix: "senha"
});

forgotsRoutes.post(
  "/forgetpassword/:email",
  limiteDeSenha,
  ForgotController.store
);
// Forma atual: e-mail, código e senha no corpo.
forgotsRoutes.post(
  "/resetpasswords",
  limiteDeSenha,
  ForgotController.resetPasswords
);
// Forma antiga (senha na URL), só enquanto houver painel aberto em cache.
forgotsRoutes.post(
  "/resetpasswords/:email/:token/:password",
  limiteDeSenha,
  ForgotController.resetPasswords
);
export default forgotsRoutes;
