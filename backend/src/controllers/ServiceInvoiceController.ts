import { Request, Response } from "express";

import AppError from "../errors/AppError";
import FiscalSetting from "../models/FiscalSetting";
import { MOTIVOS_CANCELAMENTO } from "../helpers/eventoNacional";
import {
  cancelarNfse,
  consultarNfse,
  emitirNfseDaOs,
  xmlDaNota
} from "../services/FiscalServices/EmitirNfseService";
import { pdfDaNota } from "../services/FiscalServices/DanfseService";
import { EnviarNfseAoClienteService } from "../services/FiscalServices/EnviarNfseAoClienteService";
import {
  ListarNotasFiscaisService,
  ZipDosXmlsService
} from "../services/FiscalServices/ListarNotasFiscaisService";

/*
 * NFS-e. A régua de permissão mora AQUI, num lugar só:
 *
 * | ação | quem |
 * |---|---|
 * | emitir, consultar, enviar ao cliente, PDF, XML | admin, ou qualquer usuário se a empresa ligou "permitir atendentes" |
 * | cancelar | sempre admin |
 * | lista de notas e zip do período | admin |
 */
const ehAdmin = (req: Request) => req.user.profile === "admin";

const exigirAdmin = (req: Request) => {
  if (!ehAdmin(req)) throw new AppError("ERR_NO_PERMISSION", 403);
};

const exigirOperador = async (req: Request) => {
  if (ehAdmin(req)) return;
  const cfg = await FiscalSetting.findOne({
    where: { companyId: req.user.companyId },
    attributes: ["permitirAtendentes"]
  });
  if (!cfg?.permitirAtendentes) {
    throw new AppError(
      "Só administradores emitem nota fiscal. Um admin pode liberar em Configurações › Nota fiscal.",
      403
    );
  }
};

/** POST /service-orders/:id/nfse */
export const emitir = async (req: Request, res: Response): Promise<Response> => {
  await exigirOperador(req);
  return res.json(
    await emitirNfseDaOs({
      serviceOrderId: req.params.id,
      companyId: req.user.companyId,
      userId: Number(req.user.id)
    })
  );
};

/** POST /nfse/:notaId/consultar */
export const consultar = async (req: Request, res: Response): Promise<Response> => {
  await exigirOperador(req);
  return res.json(await consultarNfse(req.params.notaId, req.user.companyId));
};

/** POST /nfse/:notaId/cancelar { codigoMotivo, justificativa } */
export const cancelar = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(
    await cancelarNfse({
      notaId: req.params.notaId,
      companyId: req.user.companyId,
      codigoMotivo: req.body?.codigoMotivo,
      justificativa: req.body?.justificativa
    })
  );
};

/** GET /nfse/motivos-de-cancelamento */
export const motivosDeCancelamento = async (
  _req: Request,
  res: Response
): Promise<Response> => res.json(MOTIVOS_CANCELAMENTO);

/** POST /nfse/:notaId/enviar */
export const enviar = async (req: Request, res: Response): Promise<Response> => {
  await exigirOperador(req);
  return res.json(await EnviarNfseAoClienteService(req.params.notaId, req.user.companyId));
};

/** GET /nfse/:notaId/xml */
export const xml = async (req: Request, res: Response): Promise<Response> => {
  await exigirOperador(req);
  const { nome, xml: conteudo } = await xmlDaNota(req.params.notaId, req.user.companyId);
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.send(conteudo);
};

/** GET /nfse/:notaId/pdf */
export const pdf = async (req: Request, res: Response): Promise<Response> => {
  await exigirOperador(req);
  // O oficial (do portal) quando dá; senão o auxiliar, marcado no cabeçalho
  // para a tela avisar que não é o DANFSe.
  const { buffer, nome, oficial } = await pdfDaNota(req.params.notaId, req.user.companyId, {
    exigirOficial: false
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  res.setHeader("X-Danfse", oficial ? "oficial" : "auxiliar");
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition, X-Danfse");
  return res.send(buffer);
};

/** GET /nfse?de=&ate=&status=&ambiente=&pagina= */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const { de, ate, status, ambiente, pagina } = req.query as any;
  return res.json(
    await ListarNotasFiscaisService({
      companyId: req.user.companyId,
      de,
      ate,
      status,
      ambiente,
      pagina
    })
  );
};

/** GET /nfse-xmls?de=&ate=&ambiente= — zip para o contador */
export const zip = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const { de, ate, ambiente } = req.query as any;
  const buffer = await ZipDosXmlsService({ companyId: req.user.companyId, de, ate, ambiente });
  const nome = `notas-fiscais-${de || "inicio"}-a-${ate || "hoje"}.zip`;
  res.setHeader("Content-Type", "application/zip");
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.send(buffer);
};
