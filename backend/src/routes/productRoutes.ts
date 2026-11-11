import express from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import uploadConfig from "../config/upload";

import * as ProductController from "../controllers/ProductController";
import * as StockIntegrationController from "../controllers/StockIntegrationController";

const productRoutes = express.Router();

const upload = multer(uploadConfig);

/*
 * API externa: consulta de produtos pelo agente de IA.
 *
 * Autenticacao pelo token da CONEXAO (Bearer), como /api/kanban/lead — nao
 * pela sessao do painel. Vem antes de tudo por clareza: o prefixo /api marca
 * o que e falado de fora.
 *
 * SO LEITURA. O agente nao movimenta estoque: um modelo que erra a quantidade
 * corromperia o saldo em silencio, e a baixa ja acontece pela O.S.
 */
productRoutes.get("/api/products/search", tokenAuth, ProductController.searchViaApi);

/*
 * As rotas com nome fixo vêm ANTES de "/products/:id" — senão "movements" e
 * "stock-settings" entram como id e caem no show. Mesma armadilha já
 * documentada em "notifications", "logo" e "board" nas O.S.
 */
productRoutes.get(
  "/products/movements",
  isAuth,
  ProductController.movements
);

productRoutes.get(
  "/products/stock-settings",
  isAuth,
  ProductController.stockSettings
);

/*
 * Alimentar o estoque de fora. Também com nome fixo, também ANTES do
 * "/products/:id" — "integration" e "import" viram id no show, e o sintoma
 * seria um 404 de produto no lugar de uma sincronização.
 *
 * Todas exigem admin, verificado no controller: mexem no saldo do catálogo
 * inteiro da empresa de uma vez.
 */
productRoutes.get(
  "/products/integration",
  isAuth,
  StockIntegrationController.show
);

productRoutes.put(
  "/products/integration",
  isAuth,
  StockIntegrationController.save
);

productRoutes.delete(
  "/products/integration",
  isAuth,
  StockIntegrationController.remove
);

productRoutes.post(
  "/products/integration/test",
  isAuth,
  StockIntegrationController.test
);

productRoutes.post(
  "/products/integration/sync",
  isAuth,
  StockIntegrationController.sync
);

/*
 * Preenche o saldo das outras unidades de todo o catálogo, ao fundo.
 *
 * Não dá para fazer isso na hora: é uma chamada por produto num teto de 60 por
 * minuto. A rota começa e responde; o progresso sai no GET da integração.
 */
productRoutes.post(
  "/products/integration/other-units/fill",
  isAuth,
  StockIntegrationController.fillOtherUnits
);

/*
 * A terceira origem: o CRM PUXA do Nex logando com a credencial da loja. Nomes
 * fixos e mais específicos que "/products/:id" — vêm antes dele naturalmente.
 * Todas admin, verificado no controller (mexem no saldo do catálogo inteiro).
 */
productRoutes.get(
  "/products/integration/nex",
  isAuth,
  StockIntegrationController.showNex
);

productRoutes.put(
  "/products/integration/nex",
  isAuth,
  StockIntegrationController.saveNex
);

productRoutes.delete(
  "/products/integration/nex",
  isAuth,
  StockIntegrationController.removeNex
);

productRoutes.post(
  "/products/integration/nex/sync",
  isAuth,
  StockIntegrationController.syncNex
);

/*
 * A quinta origem: a SmartPOS, por API com chave de duas metades. Mesma régua
 * do Nex — nomes fixos, antes de "/products/:id", admin no controller.
 */
productRoutes.get(
  "/products/integration/smartpos",
  isAuth,
  StockIntegrationController.showSmartpos
);

productRoutes.put(
  "/products/integration/smartpos",
  isAuth,
  StockIntegrationController.saveSmartpos
);

productRoutes.delete(
  "/products/integration/smartpos",
  isAuth,
  StockIntegrationController.removeSmartpos
);

productRoutes.post(
  "/products/integration/smartpos/test",
  isAuth,
  StockIntegrationController.testSmartpos
);

productRoutes.post(
  "/products/integration/smartpos/sync",
  isAuth,
  StockIntegrationController.syncSmartpos
);

/*
 * A sexta origem: o GestãoClick. Os tokens são os MESMOS da O.S.
 * (GestaoClickIntegrations); aqui ficam o interruptor do catálogo, as opções e
 * os grupos/códigos que trazem saldo. Antes de "/products/:id".
 */
productRoutes.get("/products/integration/gestaoclick", isAuth, StockIntegrationController.showGestaoClick);
productRoutes.put("/products/integration/gestaoclick", isAuth, StockIntegrationController.saveGestaoClick);
productRoutes.delete("/products/integration/gestaoclick", isAuth, StockIntegrationController.removeGestaoClick);
productRoutes.post("/products/integration/gestaoclick/test", isAuth, StockIntegrationController.testGestaoClick);
productRoutes.post("/products/integration/gestaoclick/sync", isAuth, StockIntegrationController.syncGestaoClick);

/*
 * A sétima origem: a tabela de preços (e de prazos) de serviço da VIRABC.
 * Antes de "/products/:id".
 */
productRoutes.get("/products/integration/virabc", isAuth, StockIntegrationController.showVirabc);
productRoutes.put("/products/integration/virabc", isAuth, StockIntegrationController.saveVirabc);
productRoutes.delete("/products/integration/virabc", isAuth, StockIntegrationController.removeVirabc);
productRoutes.post("/products/integration/virabc/test", isAuth, StockIntegrationController.testVirabc);
productRoutes.post("/products/integration/virabc/sync", isAuth, StockIntegrationController.syncVirabc);

// Planilha (CSV/XLS/XLSX) — o outro caminho, mesmo núcleo de sincronização.
productRoutes.post(
  "/products/import",
  isAuth,
  upload.array("file"),
  StockIntegrationController.importSpreadsheet
);

/*
 * Apagar de verdade — um ou vários, sempre por lista no corpo.
 *
 * Nome fixo, então vem ANTES de "/products/:id" (aqui o risco é outro: um
 * POST em "/products/delete" cairia no ":id/movements" se a ordem virasse).
 * É POST e não DELETE porque o corpo com a lista de ids precisa atravessar
 * proxy e cliente sem depender de quem aceita corpo em DELETE.
 */
productRoutes.post("/products/delete", isAuth, ProductController.removeMany);

productRoutes.get("/products", isAuth, ProductController.index);

productRoutes.post("/products", isAuth, ProductController.store);

productRoutes.get("/products/:id", isAuth, ProductController.show);

productRoutes.put("/products/:id", isAuth, ProductController.update);

// Desativa (não apaga) — só admin, verificado no controller.
productRoutes.delete("/products/:id", isAuth, ProductController.remove);

productRoutes.post(
  "/products/:id/movements",
  isAuth,
  ProductController.move
);

// "Tem em outra unidade?" — uma chamada ao Minha Loja Conectada, na hora.
productRoutes.post(
  "/products/:id/other-units",
  isAuth,
  StockIntegrationController.otherUnits
);

export default productRoutes;
