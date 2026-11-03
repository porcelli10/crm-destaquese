import express from "express";
import isAuth from "../middleware/isAuth";

import * as FinancialController from "../controllers/FinancialController";
import * as ChargeRuleController from "../controllers/ChargeRuleController";

const financialRoutes = express.Router();

// Nome fixo antes de "/finance/:id", senão "summary" vira um id.
financialRoutes.get("/finance/summary", isAuth, FinancialController.overview);

financialRoutes.get("/finance/dre", isAuth, FinancialController.dre);

/*
 * Fechamento do caixa do dia (2026-11-03). Nomes fixos, antes de
 * "/finance/:id" — senão "cash-closing" vira um id.
 */
financialRoutes.get("/finance/cash-closing", isAuth, FinancialController.cashClosingPreview);
financialRoutes.post("/finance/cash-closing", isAuth, FinancialController.cashClosingSave);
financialRoutes.get("/finance/cash-closings", isAuth, FinancialController.cashClosingList);
financialRoutes.delete("/finance/cash-closings/:closingId", isAuth, FinancialController.cashClosingRemove);
financialRoutes.get("/finance/cash-closing/settings", isAuth, FinancialController.cashClosingSettings);
financialRoutes.put("/finance/cash-closing/settings", isAuth, FinancialController.cashClosingSettingsSave);

/*
 * Cobranca.
 *
 * "charge-settings" vem ANTES de "/finance/:id" — senao a palavra vira um id,
 * a armadilha ja documentada em "notifications", "logo", "board", "painel" e
 * "spins". As de ":id/charge" nao correm esse risco (o :id ja esta na frente),
 * mas ficam juntas por serem o mesmo assunto.
 */
financialRoutes.get(
  "/finance/charge-settings",
  isAuth,
  FinancialController.chargeSettings
);
financialRoutes.put(
  "/finance/charge-settings",
  isAuth,
  FinancialController.updateChargeSettings
);
/*
 * Cobranca AVULSA — sem lancamento previo. Nome fixo, entao vem antes das de
 * ":id" pela mesma razao de "charge-settings".
 */
financialRoutes.get(
  "/finance/charge-preview",
  isAuth,
  FinancialController.chargePreview
);
financialRoutes.post(
  "/finance/charge",
  isAuth,
  FinancialController.standaloneCharge
);

/*
 * A régua de cobrança automática. Todas de nome fixo, então TODAS vêm antes de
 * "/finance/:id" — senão "charge-rule" vira um id, a mesma armadilha de
 * "notifications", "logo", "board" e "painel".
 *
 * Só admin, inclusive para ler: a régua decide quem recebe cobrança e quanto a
 * loja gasta com isso.
 */
financialRoutes.get(
  "/finance/charge-rule",
  isAuth,
  ChargeRuleController.index
);
/*
 * Criar a cobrança JÁ COM o cliente (nome, telefone, e-mail). Nome fixo, então
 * vem antes de "/finance/:id" pela mesma razão de "charge-settings".
 */
financialRoutes.post(
  "/finance/charges",
  isAuth,
  FinancialController.createCharge
);

/* O histórico de cobranças enviadas — nome fixo, então antes de "/finance/:id". */
financialRoutes.get(
  "/finance/charge-dispatches",
  isAuth,
  ChargeRuleController.dispatches
);
financialRoutes.put(
  "/finance/charge-rule",
  isAuth,
  ChargeRuleController.update
);
financialRoutes.put(
  "/finance/charge-rule/settings",
  isAuth,
  ChargeRuleController.settings
);
financialRoutes.post(
  "/finance/charge-rule/apply-suggested",
  isAuth,
  ChargeRuleController.applySuggested
);
financialRoutes.post(
  "/finance/charge-rule/simulate",
  isAuth,
  ChargeRuleController.simulate
);
financialRoutes.post(
  "/finance/charge-rule/run",
  isAuth,
  ChargeRuleController.run
);

financialRoutes.post("/finance/:id/charge", isAuth, FinancialController.charge);

financialRoutes.get("/finance", isAuth, FinancialController.index);
financialRoutes.post("/finance", isAuth, FinancialController.store);
financialRoutes.put("/finance/:id", isAuth, FinancialController.update);
financialRoutes.put("/finance/:id/settle", isAuth, FinancialController.settle);
financialRoutes.delete("/finance/:id", isAuth, FinancialController.remove);

export default financialRoutes;
