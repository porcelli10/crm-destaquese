import { Request, Response } from "express";

import { getIO } from "../libs/socket";
import AppError from "../errors/AppError";
import {
  ehChaveDeTarifa,
  EMPRESA_DAS_TARIFAS
} from "../helpers/custoDaCampanha";

import UpdateSettingService from "../services/SettingServices/UpdateSettingService";
import { esquecerConversasSemResposta } from "../services/TicketServices/ConversasSemRespostaService";
import ListSettingsService from "../services/SettingServices/ListSettingsService";

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;

  // if (req.user.profile !== "admin") {
  //   throw new AppError("ERR_NO_PERMISSION", 403);
  // }

  const settings = await ListSettingsService({ companyId });

  return res.status(200).json(settings);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { settingKey: key } = req.params;
  const { value } = req.body;
  const { companyId } = req.user;

  // A tarifa de campanha é da plataforma: só a Empresa 1 grava, e vale para
  // todas. Gravada em outra empresa ficaria sem leitor e pareceria aplicada.
  if (ehChaveDeTarifa(key) && Number(companyId) !== EMPRESA_DAS_TARIFAS) {
    throw new AppError(
      "A tarifa de campanha é definida pela plataforma e não pode ser alterada aqui.",
      403
    );
  }

  const setting = await UpdateSettingService({
    key,
    value,
    companyId
  });

  if (String(key).startsWith("avisoSemResposta")) esquecerConversasSemResposta(companyId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-settings`, {
    action: "update",
    setting
  });

  return res.status(200).json(setting);
};
