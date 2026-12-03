import express from "express";
import multer from "multer";
import isAuth from "../middleware/isAuth";
import uploadConfig from "../config/upload";

import * as ServiceInvoiceController from "../controllers/ServiceInvoiceController";
import * as ServiceOrderController from "../controllers/ServiceOrderController";
import * as ServiceOrderSituationController from "../controllers/ServiceOrderSituationController";

const serviceOrderRoutes = express.Router();
const upload = multer(uploadConfig);

// Situações criadas pela empresa (2026-12-03). Caminho próprio, fora de
// "/service-orders/:id".
serviceOrderRoutes.get("/service-order-situations", isAuth, ServiceOrderSituationController.index);
serviceOrderRoutes.post("/service-order-situations", isAuth, ServiceOrderSituationController.store);
serviceOrderRoutes.put("/service-order-situations/:id", isAuth, ServiceOrderSituationController.update);
serviceOrderRoutes.delete("/service-order-situations/:id", isAuth, ServiceOrderSituationController.remove);

serviceOrderRoutes.get(
  "/service-orders/statuses",
  isAuth,
  ServiceOrderController.statuses
);

// Quadro (Kanban) das O.S. agrupadas por status. Também antes de
// "/service-orders/:id" — senão "board" entra como id.
serviceOrderRoutes.get(
  "/service-orders/board",
  isAuth,
  ServiceOrderController.board
);

// Antes de "/service-orders/:id", senão "notifications" vira um id.
serviceOrderRoutes.get(
  "/service-orders/notifications",
  isAuth,
  ServiceOrderController.notifications
);

serviceOrderRoutes.put(
  "/service-orders/notifications",
  isAuth,
  ServiceOrderController.updateNotifications
);

// Idem: antes de "/service-orders/:id", senão "template" vira um id.
serviceOrderRoutes.get(
  "/service-orders/template",
  isAuth,
  ServiceOrderController.template
);

serviceOrderRoutes.put(
  "/service-orders/template",
  isAuth,
  ServiceOrderController.updateTemplate
);

// Idem: antes de "/service-orders/:id".
serviceOrderRoutes.post(
  "/service-orders/template/create",
  isAuth,
  ServiceOrderController.criarTemplate
);

// Régua de lembretes (orçamento sem resposta, pronto sem retirada, abandono).
// Antes de "/service-orders/:id", senão "lembretes" vira um id.
serviceOrderRoutes.get("/service-orders/lembretes", isAuth, ServiceOrderController.lembretes);
serviceOrderRoutes.put("/service-orders/lembretes", isAuth, ServiceOrderController.updateLembretes);
serviceOrderRoutes.post(
  "/service-orders/lembretes/template",
  isAuth,
  ServiceOrderController.criarTemplateDoLembrete
);

// Follow-up pós-venda (mensagem N dias após finalizar). Antes de
// "/service-orders/:id", senão "followup-template" vira um id.
serviceOrderRoutes.get(
  "/service-orders/followup-template",
  isAuth,
  ServiceOrderController.followupTemplate
);

serviceOrderRoutes.put(
  "/service-orders/followup-template",
  isAuth,
  ServiceOrderController.updateFollowupTemplate
);

serviceOrderRoutes.post(
  "/service-orders/followup-template/create",
  isAuth,
  ServiceOrderController.criarFollowupTemplate
);

// Apresentação da loja na O.S. (fachada, responsável, texto). Antes de
// "/service-orders/:id", senão "branding" vira um id.
serviceOrderRoutes.get("/service-orders/branding", isAuth, ServiceOrderController.apresentacao);
serviceOrderRoutes.put("/service-orders/branding", isAuth, ServiceOrderController.salvarApresentacao);
serviceOrderRoutes.post(
  "/service-orders/branding/:tipo",
  isAuth,
  upload.single("file"),
  ServiceOrderController.salvarFotoDaApresentacao
);
serviceOrderRoutes.delete(
  "/service-orders/branding/:tipo",
  isAuth,
  ServiceOrderController.removerFotoDaApresentacao
);

// Link do Modo TV. Antes de "/service-orders/:id", senão "tv-link" vira um id.
serviceOrderRoutes.get("/service-orders/tv-link", isAuth, ServiceOrderController.tvLink);
serviceOrderRoutes.post("/service-orders/tv-link", isAuth, ServiceOrderController.gerarTvLink);
serviceOrderRoutes.delete("/service-orders/tv-link", isAuth, ServiceOrderController.revogarTvLink);

// Também antes de "/service-orders/:id", pelo mesmo motivo: senão "logo"
// entraria como id e cairia no show/update/delete de uma O.S.
serviceOrderRoutes.get(
  "/service-orders/logo",
  isAuth,
  ServiceOrderController.logo
);

serviceOrderRoutes.post(
  "/service-orders/logo",
  isAuth,
  upload.single("file"),
  ServiceOrderController.uploadLogo
);

// O termo de garantia do PDF — antes de "/service-orders/:id", senão "terms"
// vira um id.
serviceOrderRoutes.get(
  "/service-orders/terms",
  isAuth,
  ServiceOrderController.terms
);

serviceOrderRoutes.put(
  "/service-orders/terms",
  isAuth,
  ServiceOrderController.saveTerms
);

// Opções do PDF (folha única A4) — antes de "/service-orders/:id", senão
// "pdf-options" vira um id.
serviceOrderRoutes.get(
  "/service-orders/pdf-options",
  isAuth,
  ServiceOrderController.pdfOptions
);

serviceOrderRoutes.put(
  "/service-orders/pdf-options",
  isAuth,
  ServiceOrderController.savePdfOptions
);

// A cor da marca no PDF — antes de "/service-orders/:id", pelo mesmo motivo.
serviceOrderRoutes.get(
  "/service-orders/color",
  isAuth,
  ServiceOrderController.color
);

serviceOrderRoutes.put(
  "/service-orders/color",
  isAuth,
  ServiceOrderController.saveColor
);

serviceOrderRoutes.delete(
  "/service-orders/logo",
  isAuth,
  ServiceOrderController.removeLogo
);

// Foto do aparelho na entrada. Antes de "/service-orders/:id", senão "photo"
// vira um id. Devolve só o nome do arquivo; quem guarda é o campo entryPhotos.
serviceOrderRoutes.post(
  "/service-orders/photo",
  isAuth,
  upload.single("file"),
  ServiceOrderController.uploadPhoto
);

serviceOrderRoutes.get("/service-orders", isAuth, ServiceOrderController.index);

// Entrega ao cliente com checklist de acessórios e 2ª conferência.
serviceOrderRoutes.post("/service-orders/:id/entrega", isAuth, ServiceOrderController.registrarEntrega);

serviceOrderRoutes.post("/service-orders", isAuth, ServiceOrderController.store);

serviceOrderRoutes.get(
  "/service-orders/:id",
  isAuth,
  ServiceOrderController.show
);

serviceOrderRoutes.put(
  "/service-orders/:id",
  isAuth,
  ServiceOrderController.update
);

serviceOrderRoutes.delete(
  "/service-orders/:id",
  isAuth,
  ServiceOrderController.remove
);

serviceOrderRoutes.get(
  "/service-orders/:id/pdf",
  isAuth,
  ServiceOrderController.pdf
);

serviceOrderRoutes.get(
  "/service-orders/:id/nfse",
  isAuth,
  ServiceOrderController.nfse
);

serviceOrderRoutes.post(
  "/service-orders/:id/nfse",
  isAuth,
  ServiceInvoiceController.emitir
);

serviceOrderRoutes.post(
  "/nfse/:notaId/consultar",
  isAuth,
  ServiceInvoiceController.consultar
);

// Rotas de nome fixo ANTES de /nfse/:notaId, senão "motivos-de-cancelamento" vira id.
serviceOrderRoutes.get("/nfse", isAuth, ServiceInvoiceController.index);
serviceOrderRoutes.get("/nfse-xmls", isAuth, ServiceInvoiceController.zip);
serviceOrderRoutes.get(
  "/nfse/motivos-de-cancelamento",
  isAuth,
  ServiceInvoiceController.motivosDeCancelamento
);
serviceOrderRoutes.get("/nfse/:notaId/xml", isAuth, ServiceInvoiceController.xml);
serviceOrderRoutes.get("/nfse/:notaId/pdf", isAuth, ServiceInvoiceController.pdf);
serviceOrderRoutes.post("/nfse/:notaId/cancelar", isAuth, ServiceInvoiceController.cancelar);
serviceOrderRoutes.post("/nfse/:notaId/enviar", isAuth, ServiceInvoiceController.enviar);

serviceOrderRoutes.post(
  "/service-orders/:id/send",
  isAuth,
  ServiceOrderController.send
);

export default serviceOrderRoutes;
