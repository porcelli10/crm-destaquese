import { Request, Response } from "express";

import AppError from "../errors/AppError";
import ListPipelinesService from "../services/PipelineServices/ListPipelinesService";
import CreatePipelineService from "../services/PipelineServices/CreatePipelineService";
import UpdatePipelineService from "../services/PipelineServices/UpdatePipelineService";
import DeletePipelineService from "../services/PipelineServices/DeletePipelineService";

/**
 * Montar funil é configuração da empresa, então só admin escreve. LER é de
 * todo mundo: o seletor do quadro precisa da lista, e quem trabalha no Kanban
 * é o atendente.
 */
const somenteAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.status(200).json(await ListPipelinesService(companyId));
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { name } = req.body;

  const pipeline = await CreatePipelineService({ companyId, name });
  return res.status(201).json(pipeline);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { pipelineId } = req.params;
  const { name, position, closedTagId, defaultLaneName, defaultLaneColor } =
    req.body;

  const pipeline = await UpdatePipelineService({
    id: Number(pipelineId),
    companyId,
    name,
    position,
    defaultLaneName,
    defaultLaneColor,
    // `undefined` não mexe no campo; `null` desliga o fechamento por valor. Os
    // dois precisam ser distinguíveis, senão não haveria como desligar.
    closedTagId: closedTagId === undefined ? undefined : closedTagId
  });

  return res.status(200).json(pipeline);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);
  const { companyId } = req.user;
  const { pipelineId } = req.params;

  await DeletePipelineService(Number(pipelineId), companyId);
  return res.status(200).json({ message: "Funil removido." });
};
