import * as Yup from "yup";

import AppError from "../../errors/AppError";
import ShowUserService from "./ShowUserService";
import Company from "../../models/Company";
import User from "../../models/User";
import { percentualAceitavel, percentualValido } from "../../helpers/comissaoDaVenda";
import { baseValida } from "../../helpers/comissaoDoTecnico";
import {
  LIMITE_DE_CARACTERES,
  saudacaoAceitavel,
  saudacaoValida
} from "../../helpers/saudacaoAoAceitar";
import { aparelhoDoAtendente } from "../../helpers/ligacaoPeloCrm";

interface UserData {
  email?: string;
  password?: string;
  name?: string;
  profile?: string;
  companyId?: number;
  queueIds?: number[];
  whatsappId?: number;
  allTicket?: string;
  /** % de comissão sobre vendas; vazio/nulo = usa o padrão da empresa */
  commissionRate?: number | string | null;
  /** % e base da comissão do técnico na O.S.; vazio = usa o padrão da empresa */
  technicianCommissionRate?: number | string | null;
  technicianCommissionBase?: string | null;
  /** saudação própria ao aceitar; vazio/nulo = usa o texto padrão da empresa */
  acceptGreeting?: string | null;
  /** ramal ou celular para ligar pelo CRM; vazio = não liga */
  voipPhone?: string | null;
  /** vê os atendimentos da empresa inteira; ausente não mexe */
  verTodasConversas?: boolean;
}

interface Request {
  userData: UserData;
  userId: string | number;
  companyId: number;
  requestUserId: number;
}

interface Response {
  id: number;
  name: string;
  email: string;
  profile: string;
  profilePicUrl?: string | null;
  commissionRate?: number | null;
  technicianCommissionRate?: number | null;
  technicianCommissionBase?: string | null;
  acceptGreeting?: string | null;
  voipPhone?: string | null;
  verTodasConversas?: boolean;
}

const UpdateUserService = async ({
  userData,
  userId,
  companyId,
  requestUserId
}: Request): Promise<Response | undefined> => {
  const user = await ShowUserService(userId);

  const requestUser = await User.findByPk(requestUserId);

  // Isolamento multi-tenant: um admin não-super só pode editar usuários da
  // própria empresa. Usa o companyId REAL do usuário-alvo (não o do body, que é
  // controlado pelo cliente e permitia tomada de conta entre empresas).
  if (
    requestUser.super === false &&
    Number(user.companyId) !== Number(companyId)
  ) {
    throw new AppError("O usuário não pertence à esta empresa");
  }

  const schema = Yup.object().shape({
    name: Yup.string().min(2),
    email: Yup.string().email(),
    profile: Yup.string(),
    password: Yup.string(),
	allTicket: Yup.string()
  });

  const {
    email,
    password,
    profile,
    name,
    queueIds = [],
    whatsappId,
    allTicket,
    commissionRate,
    technicianCommissionRate,
    technicianCommissionBase,
    acceptGreeting,
    voipPhone,
    verTodasConversas
  } = userData;

  try {
    await schema.validate({ email, password, profile, name, allTicket });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  // Fora de 0–100 é recusado com o motivo; em branco volta a "usa o padrão da
  // empresa". `undefined` não mexe no que está gravado — a tela de Perfil e o
  // seletor de foto também salvam por aqui e não conhecem o campo.
  if (!percentualAceitavel(commissionRate) || !percentualAceitavel(technicianCommissionRate)) {
    throw new AppError("A comissão deve ser um percentual entre 0 e 100.", 400);
  }

  // Texto grande demais é recusado com o motivo; em branco volta a "usa o
  // padrão da empresa". `undefined` não mexe no gravado, pela mesma razão do
  // percentual acima: a tela de Perfil e o seletor de foto salvam por aqui e
  // não conhecem o campo.
  if (!saudacaoAceitavel(acceptGreeting)) {
    throw new AppError(
      `A saudação ao aceitar deve ter no máximo ${LIMITE_DE_CARACTERES} caracteres.`,
      400
    );
  }

  // Celular inválido é recusado com o motivo: um número errado aqui faria o
  // provedor chamar outra pessoa toda vez que este atendente clicasse em
  // Ligar. `undefined` não mexe no gravado (Perfil e foto salvam por aqui).
  const celular = aparelhoDoAtendente(voipPhone);
  if (celular === false) {
    throw new AppError(
      "Ramal ou celular para ligações inválido. Informe o ramal (ex.: 1001) ou o celular com DDD.",
      400
    );
  }

  await user.update({
    email,
    password,
    profile,
    name,
    whatsappId: whatsappId || null,
	allTicket,
    ...(commissionRate === undefined
      ? {}
      : { commissionRate: percentualValido(commissionRate) }),
    // A comissão do TÉCNICO: o % congela na O.S. quando ela é concluída, então
    // mudar aqui vale só para as próximas. `undefined` não mexe no gravado.
    ...(technicianCommissionRate === undefined
      ? {}
      : { technicianCommissionRate: percentualValido(technicianCommissionRate) }),
    ...(technicianCommissionBase === undefined
      ? {}
      : { technicianCommissionBase: baseValida(technicianCommissionBase) }),
    ...(acceptGreeting === undefined
      ? {}
      : { acceptGreeting: saudacaoValida(acceptGreeting) }),
    ...(celular === undefined ? {} : { voipPhone: celular }),
    // Ausente não mexe: a tela de Perfil e a troca de foto salvam por esta
    // mesma rota sem conhecer o campo, e desligariam a visão sem ninguém pedir.
    ...(verTodasConversas === undefined
      ? {}
      : { verTodasConversas: verTodasConversas === true })
  });

  await user.$set("queues", queueIds);

  await user.reload();

  const company = await Company.findByPk(user.companyId);

  const serializedUser = {
    id: user.id,
    name: user.name,
    email: user.email,
    profile: user.profile,
    companyId: user.companyId,
    company,
    queues: user.queues,
    // Este objeto vira o payload do socket, e o reducer da tela de Usuários
    // SUBSTITUI a linha inteira: sem o campo, salvar qualquer edição faria a
    // foto sumir da tabela de quem estivesse com ela aberta.
    profilePicUrl: user.profilePicUrl,
    commissionRate: user.commissionRate,
    technicianCommissionRate: user.technicianCommissionRate,
    technicianCommissionBase: user.technicianCommissionBase,
    acceptGreeting: user.acceptGreeting,
    voipPhone: user.voipPhone,
    verTodasConversas: user.verTodasConversas
  };

  return serializedUser;
};

export default UpdateUserService;
