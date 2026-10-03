import * as Yup from "yup";
import { Request, Response } from "express";
import { getIO } from "../libs/socket";

import ListService from "../services/QuickMessageService/ListService";
import CreateService from "../services/QuickMessageService/CreateService";
import ShowService from "../services/QuickMessageService/ShowService";
import UpdateService from "../services/QuickMessageService/UpdateService";
import DeleteService from "../services/QuickMessageService/DeleteService";
import FindService from "../services/QuickMessageService/FindService";

import QuickMessage from "../models/QuickMessage";

import { head } from "lodash";
import fs from "fs";
import path from "path";

import AppError from "../errors/AppError";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
  categoryId?: string;
};

type StoreData = {
  shortcode: string;
  message: string;
  userId: number | number;
  categoryId?: number | string | null;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber, categoryId } = req.query as IndexQuery;
  const { companyId } = req.user;

  const { records, count, hasMore } = await ListService({
    searchParam,
    pageNumber,
    companyId,
    categoryId
  });

  return res.json({ records, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const data = req.body as StoreData;

  const schema = Yup.object().shape({
    shortcode: Yup.string().required(),
    message: Yup.string().required()
  });

  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const record = await CreateService({
    ...data,
    companyId,
    userId: req.user.id
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-quickmessage`, {
    action: "create",
    record
  });

  return res.status(200).json(record);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const record = await ShowService(id, companyId);

  return res.status(200).json(record);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const data = req.body as StoreData;
  const { companyId } = req.user;

  const schema = Yup.object().shape({
    shortcode: Yup.string().required(),
    message: Yup.string().required()
  });

  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const { id } = req.params;

  const record = await UpdateService({
    ...data,
    id,
    companyId
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-quickmessage`, {
    action: "update",
    record
  });

  return res.status(200).json(record);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  await DeleteService(id, companyId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-quickmessage`, {
    action: "delete",
    id
  });

  return res.status(200).json({ message: "Contact deleted" });
};

/**
 * A lista que alimenta o atalho "/" do campo de mensagem.
 *
 * O `companyId` sai do TOKEN, nunca da query string. Antes ele vinha do que o
 * chamador mandasse (`req.query`), e como a rota só pede `isAuth`, qualquer
 * usuário logado de qualquer cliente do CRM lia as respostas rápidas de outra
 * empresa trocando um número na URL — com o preço, o endereço e a condição
 * comercial que elas carregam. Mesma régua do resto do sistema: quem diz de
 * qual empresa é a requisição é a sessão, não quem a fez.
 */
export const findList = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const records: QuickMessage[] = await FindService({ companyId });

  return res.status(200).json(records);
};

export const mediaUpload = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;
  const files = req.files as Express.Multer.File[];
  const file = head(files);

  try {
    const quickmessage = await QuickMessage.findOne({ where: { id, companyId } });
    if (!quickmessage) {
      throw new AppError("ERR_NO_QUICKMESSAGE_FOUND", 404);
    }

    quickmessage.update ({
      mediaPath: file.filename,
      mediaName: file.originalname
    });

    return res.send({ mensagem: "Arquivo Anexado" });
    } catch (err: any) {
      throw new AppError(err.message);
  }
};

export const deleteMedia = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user

  try {
    const quickmessage = await QuickMessage.findOne({ where: { id, companyId } });
    if (!quickmessage) {
      throw new AppError("ERR_NO_QUICKMESSAGE_FOUND", 404);
    }
    // O arquivo no disco se chama `mediaPath` (o `mediaName` é só o nome
    // original, para exibir). Pelo `mediaName` o arquivo quase nunca era
    // achado e ficava órfão. `getDataValue` porque o getter devolve a URL.
    const noDisco = quickmessage.getDataValue("mediaPath");
    const filePath = path.resolve(
      "public",
      "quickMessage",
      path.basename(String(noDisco || quickmessage.mediaName || ""))
    );
    const fileExists = fs.existsSync(filePath);
    if (fileExists) {
      fs.unlinkSync(filePath);
    }
    quickmessage.update ({
      mediaPath: null,
      mediaName: null
    });

    return res.send({ mensagem: "Arquivo Excluído" });
    } catch (err: any) {
      throw new AppError(err.message);
  }
};