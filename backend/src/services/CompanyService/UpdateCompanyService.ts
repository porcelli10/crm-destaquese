import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import Setting from "../../models/Setting";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import {
  esquecerSituacaoDaEmpresa,
  podeSerPausada
} from "../../helpers/empresaPausada";
import { linkDeAvaliacaoDoCadastro as linkDeAvaliacao } from "../../helpers/avaliacaoDoGoogle";
import { instalarAvaliacaoGoogleSemEsperar } from "../MessageFunnelServices/InstalarAvaliacaoGoogleService";


interface CompanyData {
  name: string;
  id?: number | string;
  phone?: string;
  email?: string;
  status?: boolean;
  planId?: number;
  campaignsEnabled?: boolean;
  dueDate?: string;
  recurrence?: string;
  googleReviewUrl?: string | null;
}

const UpdateCompanyService = async (
  companyData: CompanyData
): Promise<Company> => {
  const company = await Company.findByPk(companyData.id);
  const {
    name,
    phone,
    email,
    status,
    planId,
    campaignsEnabled,
    dueDate,
    recurrence
  } = companyData;

  if (!company) {
    throw new AppError("ERR_NO_COMPANY_FOUND", 404);
  }

  if (status === false && !podeSerPausada(company.id)) {
    throw new AppError("A empresa administradora não pode ser pausada.", 400);
  }

  const pausouAgora = status === false && company.status !== false;

  const googleReviewUrl = linkDeAvaliacao(companyData.googleReviewUrl);
  const linkMudou =
    googleReviewUrl !== undefined &&
    googleReviewUrl !== null &&
    googleReviewUrl !== company.googleReviewUrl;

  await company.update({
    ...(googleReviewUrl !== undefined ? { googleReviewUrl } : {}),
    name,
    phone,
    email,
    status,
    planId,
    dueDate,
    recurrence
  });

  if (status !== undefined) esquecerSituacaoDaEmpresa(company.id);

  // Link novo: cria o `avaliacao_google` nas conexões oficiais que não têm.
  // Sem esperar — a Meta leva segundos, e o salvar não pode esperar por isso.
  if (linkMudou) instalarAvaliacaoGoogleSemEsperar(company.id);

  // Quem está com o painel aberto é derrubado na hora: o aviso leva a tela ao
  // login, e o socket da empresa é desconectado (sem isso as mensagens novas
  // continuariam chegando à tela de quem não tem mais acesso).
  if (pausouAgora) {
    try {
      const io = getIO();
      io.to(`company-${company.id}-mainchannel`).emit(`company-${company.id}-paused`, {
        companyId: company.id
      });
      io.in(`company-${company.id}-mainchannel`).disconnectSockets(true);
    } catch (err) {
      logger.warn(`[empresa] pausada ${company.id}, mas o socket não foi avisado: ${err}`);
    }
  }

  if (companyData.campaignsEnabled !== undefined) {
    const [setting, created] = await Setting.findOrCreate({
      where: {
        companyId: company.id,
        key: "campaignsEnabled"
      },
      defaults: {
        companyId: company.id,
        key: "campaignsEnabled",
        value: `${campaignsEnabled}`
      }
    });
    if (!created) {
      await setting.update({ value: `${campaignsEnabled}` });
    }
  }

  return company;
};

export default UpdateCompanyService;
