import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  consultarNfse,
  emitirNfseDaOs,
  xmlDaNota
} from "../services/FiscalServices/EmitirNfseService";

/*
 * NFS-e (Fase 3). Emitir e consultar são de ADMIN por enquanto: o ambiente
 * começa em homologação, e quem testa é quem configurou. Quando a emissão for
 * para produção no balcão, a régua muda aqui — num lugar só.
 */
const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

/** POST /service-orders/:id/nfse */
export const emitir = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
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
  exigirAdmin(req);
  return res.json(await consultarNfse(req.params.notaId, req.user.companyId));
};

/** GET /nfse/:notaId/xml */
export const xml = async (req: Request, res: Response): Promise<Response> => {
  const { nome, xml: conteudo } = await xmlDaNota(req.params.notaId, req.user.companyId);
  res.setHeader("Content-Type", "application/xml; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${nome}"`);
  res.setHeader("Access-Control-Expose-Headers", "Content-Disposition");
  return res.send(conteudo);
};
