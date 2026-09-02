import express from "express";
import isAuth from "../middleware/isAuth";

import * as SmsController from "../controllers/SmsController";

const smsRoutes = express.Router();

// --- A empresa ---
//
// `/sms/balance` e `/sms/transactions` saíram em 2026-09-02 com a revenda:
// saldo, teto diário e extrato de segmentos eram dela. O que a tela ainda
// precisa saber — "esta empresa consegue enviar?" — virou `/sms/status`.
smsRoutes.get("/sms/status", isAuth, SmsController.situacao);
smsRoutes.post("/sms/preview", isAuth, SmsController.previa);
smsRoutes.post("/sms/send", isAuth, SmsController.enviar);

// Descadastro da própria lista (a permissão de admin é conferida no controller).
smsRoutes.get("/sms/opt-outs", isAuth, SmsController.listarDescadastros);
smsRoutes.post("/sms/opt-outs", isAuth, SmsController.criarDescadastro);
smsRoutes.delete("/sms/opt-outs/:number", isAuth, SmsController.removerDescadastro);

// --- A conta de SMS do PROPRIO cliente (BYOA) ---
//
// Prefixo proprio ("/sms/integration"), entao nao ha risco de a palavra virar
// um :id — a armadilha ja documentada em "logo", "notifications" e "board".
// A permissao de admin e conferida no controller, junto do dado.
smsRoutes.get("/sms/integration", isAuth, SmsController.mostrarIntegracao);
smsRoutes.put("/sms/integration", isAuth, SmsController.salvarIntegracao);
smsRoutes.delete("/sms/integration", isAuth, SmsController.removerIntegracao);
smsRoutes.post("/sms/integration/test", isAuth, SmsController.testarIntegracao);
smsRoutes.get("/sms/integration/balance", isAuth, SmsController.saldoDoProvedor);
smsRoutes.get("/sms/integration/routes", isAuth, SmsController.rotasDoProvedor);
smsRoutes.get("/sms/integration/sent", isAuth, SmsController.entregasDoProvedor);

// --- Painel da Destaque-se (super admin, conferido no controller) ---
//
// Sobrou UMA. `GET /sms/admin/companies` e `PUT /sms/admin/companies/:id`
// saíram em 2026-09-02: eram o interruptor comercial da revenda (saldo, teto
// diário, ligar o SMS por empresa). O bloqueio global fica — ele é descadastro,
// não controle de custo.
//
// "/sms/admin/..." tem prefixo próprio justamente para não haver a armadilha de
// "logo" e "notifications" virarem um :id, como já aconteceu nas rotas de
// Ordem de Serviço.
smsRoutes.post("/sms/admin/block", isAuth, SmsController.bloquearGlobalmente);

export default smsRoutes;
