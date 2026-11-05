import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  mostrarConfiguracaoFiscal,
  OPCOES_FISCAIS,
  removerCertificadoA1,
  salvarCertificadoA1,
  salvarConfiguracaoFiscal
} from "../services/FiscalServices/ConfiguracaoFiscalService";
import {
  criarTemplateDaNota,
  statusDoTemplateDaNota
} from "../services/FiscalServices/TemplateDaNotaService";
import { CORPO_DA_NOTA, NOME_SUGERIDO_DA_NOTA } from "../helpers/templateDaNota";

/**
 * Configuração fiscal da empresa (NFS-e, padrão nacional).
 *
 * **Admin, inclusive para LER**: a resposta traz CNPJ, inscrição e os dados
 * do certificado. O certificado e a senha nunca saem.
 */
const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

/** GET /fiscal-settings */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json({
    configuracao: await mostrarConfiguracaoFiscal(req.user.companyId),
    opcoes: OPCOES_FISCAIS
  });
};

/** PUT /fiscal-settings */
export const update = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  const {
    ambiente,
    cnpj,
    inscricaoMunicipal,
    codigoMunicipio,
    simplesNacional,
    regimeApuracaoSN,
    regimeEspecial,
    serieDps,
    proximoNumeroDps,
    codigoServico,
    codigoServicoMunicipal,
    descricaoServico,
    aliquotaIss,
    permitirAtendentes,
    templateNotaNome,
    templateNotaIdioma
  } = req.body || {};

  return res.json(
    await salvarConfiguracaoFiscal(req.user.companyId, {
      ambiente,
      cnpj,
      inscricaoMunicipal,
      codigoMunicipio,
      simplesNacional,
      regimeApuracaoSN,
      regimeEspecial,
      serieDps,
      proximoNumeroDps,
      codigoServico,
      codigoServicoMunicipal,
      descricaoServico,
      aliquotaIss,
      permitirAtendentes,
      templateNotaNome,
      templateNotaIdioma
    })
  );
};

/** POST /fiscal-settings/certificate (multipart: arquivo + senha) */
export const uploadCertificate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const arquivo = (req as any).file as Express.Multer.File | undefined;
  return res.json(
    await salvarCertificadoA1(
      req.user.companyId,
      arquivo?.buffer,
      req.body?.senha
    )
  );
};

/** DELETE /fiscal-settings/certificate */
export const removeCertificate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await removerCertificadoA1(req.user.companyId));
};

/** GET /fiscal-settings/template — situação do template da nota na Meta */
export const templateStatus = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json({
    status: await statusDoTemplateDaNota(req.user.companyId),
    corpo: CORPO_DA_NOTA,
    nomeSugerido: NOME_SUGERIDO_DA_NOTA
  });
};

/** POST /fiscal-settings/template { nome } — cria o template na WABA */
export const templateCreate = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);
  return res.json(await criarTemplateDaNota(req.user.companyId, req.body?.nome));
};
