import { Request, Response } from "express";

import AppError from "../errors/AppError";
import CreateMediaAssetService from "../services/MediaAssetServices/CreateMediaAssetService";
import DeleteMediaAssetService from "../services/MediaAssetServices/DeleteMediaAssetService";
import ListMediaAssetsService from "../services/MediaAssetServices/ListMediaAssetsService";
import { apagarUploadNaoEnviado } from "../helpers/apagarUploadNaoEnviado";

/**
 * A biblioteca de mídia da empresa.
 *
 * **Admin.** Cadastrar mídia é montar o que vai sair para o cliente, e quem
 * monta funil é quem monta automação — a mesma plateia. Ler também é de admin:
 * a lista existe para o editor de funil, que é dele.
 */
const exigirAdmin = (req: Request): number => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return req.user.companyId;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { mediaType, searchParam } = req.query as {
    mediaType?: string;
    searchParam?: string;
  };

  const assets = await ListMediaAssetsService({
    companyId,
    mediaType,
    searchParam
  });

  return res.json({ assets });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  /*
   * A permissão é conferida ANTES de mexer em arquivo — mas o multer já gravou
   * em `public/` no middleware, então a recusa tem de limpar. Sem isso cada
   * tentativa de um não-admin deixaria o upload largado, que é a origem exata
   * dos 23,9 GB de órfãos de 2026-08-28.
   */
  if (req.user.profile !== "admin") {
    apagarUploadNaoEnviado(req.file?.path);
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { companyId } = req.user;
  const { name } = req.body as { name?: string };

  const asset = await CreateMediaAssetService({
    companyId,
    name: name || req.file?.originalname || "",
    media: req.file as Express.Multer.File
  });

  return res.status(201).json(asset);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const companyId = exigirAdmin(req);
  const { mediaId } = req.params;

  await DeleteMediaAssetService(mediaId, companyId);

  return res.status(200).json({ message: "Arquivo removido." });
};
