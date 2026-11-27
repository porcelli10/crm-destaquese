import { Request, Response } from "express";
import AppError from "../errors/AppError";
import CriarTemplateDaPesquisaService from "../services/SatisfactionSurveyServices/CriarTemplateDaPesquisaService";

/**
 * POST /satisfaction-surveys/template — cria na Meta o template da pesquisa
 * antes do Google (Texto 2) ou o do pedido direto (Texto 1). Só admin: cria
 * template na WABA da loja.
 */
export const criarTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);

  const { tipo, nomeDaLoja, googleUrl, nome, whatsappId } = req.body || {};

  const resultado = await CriarTemplateDaPesquisaService({
    companyId,
    tipo,
    nomeDaLoja,
    googleUrl,
    nome,
    whatsappId: whatsappId ? Number(whatsappId) : null
  });

  return res.status(201).json(resultado);
};
