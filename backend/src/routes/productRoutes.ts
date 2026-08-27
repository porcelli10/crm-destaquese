import express from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import tokenAuth from "../middleware/tokenAuth";
import stockPushAuth from "../middleware/stockPushAuth";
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
 * API externa: o sistema da loja EMPURRA o catálogo para cá (PEDRINHO/Nextar).
 *
 * Autenticacao pelo token de ENTRADA da integração de estoque (Bearer), que é
 * emitido pelo CRM na tela "Alimentar estoque" — não é o token da conexão do
 * WhatsApp usado logo acima, e não é a sessão do painel. Quem chama aqui é uma
 * automação rodando na loja, sem ninguém logado.
 *
 * ESCREVE, ao contrário da rota do agente de IA. Por isso a credencial é
 * própria, revogável sozinha e ligada a uma empresa só: o token diz de quem é
 * o envio, e o corpo não informa empresa nenhuma.
 */
productRoutes.post(
  "/api/stock/push",
  stockPushAuth,
  StockIntegrationController.receberDoPedrinho
);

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
 * A terceira origem, do lado da TELA: emitir, girar e revogar o token que o
 * PEDRINHO usa em "/api/stock/push".
 *
 * Nome fixo e mais específico que "/products/integration", então a ordem entre
 * as duas não importa para o Express (ele casa o caminho inteiro) — mas elas
 * ficam juntas de propósito: são a mesma tela, e separá-las faria a próxima
 * pessoa procurar a segunda no arquivo errado.
 */
productRoutes.get(
  "/products/integration/pedrinho",
  isAuth,
  StockIntegrationController.showPedrinho
);

productRoutes.put(
  "/products/integration/pedrinho",
  isAuth,
  StockIntegrationController.savePedrinho
);

productRoutes.delete(
  "/products/integration/pedrinho",
  isAuth,
  StockIntegrationController.removePedrinho
);

/*
 * A quarta origem: o CRM PUXA do Nex logando com a credencial da loja. Nomes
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
