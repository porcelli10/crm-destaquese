import "./bootstrap";
import "reflect-metadata";
import "express-async-errors";
import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import compression from "compression";
import * as Sentry from "@sentry/node";

import "./database";
import uploadConfig from "./config/upload";
import AppError from "./errors/AppError";
import routes from "./routes";
import { logger } from "./utils/logger";
import { messageQueue, sendScheduledMessages } from "./queues";
import bodyParser from 'body-parser';

Sentry.init({ dsn: process.env.SENTRY_DSN });

const app = express();

app.set("queues", {
  messageQueue,
  sendScheduledMessages
});

const bodyparser = require('body-parser');
app.use(bodyParser.json({ limit: '10mb' }));

/**
 * A API respondia SEM compressão nenhuma. Medido em 2026-08-14: a lista do
 * Kanban de uma empresa saía com 186 KB de JSON puro, e a transferência era o
 * maior custo da tela — 0,35s dos 0,92s, contra 0,18s de servidor.
 *
 * JSON é o caso ideal para gzip: os nomes das chaves se repetem em cada linha
 * da lista. Aqui a mesma resposta cai para a casa das dezenas de KB.
 *
 * Vale para TODAS as telas de lista (atendimentos, contatos, mensagens), não
 * só para o Kanban.
 *
 * O `compression` decide pelo content-type e pula o que já vem comprimido, então
 * imagem, áudio e PDF servidos em /public passam direto, sem gastar CPU à toa.
 */
app.use(compression());

app.use(
  cors({
    credentials: true,
    origin: process.env.FRONTEND_URL
  })
);
app.use(cookieParser());
app.use(express.json());
app.use(Sentry.Handlers.requestHandler());
app.use("/public", express.static(uploadConfig.directory));
app.use(routes);

app.use(Sentry.Handlers.errorHandler());

app.use(async (err: Error, req: Request, res: Response, _: NextFunction) => {

  if (err instanceof AppError) {
    logger.warn(err);
    return res.status(err.statusCode).json({ error: err.message });
  }

  logger.error(err);
  return res.status(500).json({ error: "ERR_INTERNAL_SERVER_ERROR" });
});

export default app;
