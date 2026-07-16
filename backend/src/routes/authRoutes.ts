import { Router } from "express";
import * as SessionController from "../controllers/SessionController";
import * as UserController from "../controllers/UserController";
import isAuth from "../middleware/isAuth";
import envTokenAuth from "../middleware/envTokenAuth";
import rateLimiter from "../middleware/rateLimiter";

const authRoutes = Router();

// Anti brute-force / credential-stuffing no login (por IP).
const loginLimiter = rateLimiter({
  windowMs: 5 * 60 * 1000,
  max: 20,
  keyPrefix: "login"
});

authRoutes.post("/signup", envTokenAuth, UserController.store);
authRoutes.post("/login", loginLimiter, SessionController.store);
authRoutes.post("/refresh_token", SessionController.update);
authRoutes.delete("/logout", isAuth, SessionController.remove);
authRoutes.get("/me", isAuth, SessionController.me);

export default authRoutes;
