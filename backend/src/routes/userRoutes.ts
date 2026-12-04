import { Router } from "express";
import multer from "multer";

import isAuth from "../middleware/isAuth";
import uploadConfig from "../config/upload";
import * as UserController from "../controllers/UserController";

const userRoutes = Router();
const upload = multer(uploadConfig);

userRoutes.get("/users", isAuth, UserController.index);

userRoutes.get("/users/list", isAuth, UserController.list);

userRoutes.post("/users", isAuth, UserController.store);

// A pessoa troca a PRÓPRIA senha (popup do primeiro acesso). Antes de
// "/users/:userId" por leitura; o id vem do token, nunca da URL.
userRoutes.post("/users/me/password", isAuth, UserController.trocarMinhaSenha);

// Foto do atendente. Antes de "/users/:userId" não é necessário (o caminho tem
// um segmento a mais e o método difere), mas fica junto por leitura.
//
// Quem pode trocar a foto de quem é decidido no serviço: o próprio atendente,
// ou um admin da mesma empresa. Por isso NÃO há guarda de perfil aqui — uma
// checagem `profile !== "admin"` na rota impediria o atendente de trocar a
// própria, que é o caso principal.
userRoutes.post(
  "/users/:userId/avatar",
  isAuth,
  upload.single("file"),
  UserController.uploadAvatar
);

userRoutes.delete("/users/:userId/avatar", isAuth, UserController.removeAvatar);

userRoutes.put("/users/:userId", isAuth, UserController.update);

userRoutes.get("/users/:userId", isAuth, UserController.show);

userRoutes.delete("/users/:userId", isAuth, UserController.remove);

userRoutes.post("/users/set-language/:newLanguage", isAuth, UserController.setLanguage)

export default userRoutes;
