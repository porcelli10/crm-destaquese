import * as Yup from "yup";

import AppError from "../../errors/AppError";
import ShowUserService from "./ShowUserService";
import Company from "../../models/Company";
import User from "../../models/User";
import { percentualAceitavel, percentualValido } from "../../helpers/comissaoDaVenda";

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
    commissionRate
  } = userData;

  try {
    await schema.validate({ email, password, profile, name, allTicket });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  // Fora de 0–100 é recusado com o motivo; em branco volta a "usa o padrão da
  // empresa". `undefined` não mexe no que está gravado — a tela de Perfil e o
  // seletor de foto também salvam por aqui e não conhecem o campo.
  if (!percentualAceitavel(commissionRate)) {
    throw new AppError("A comissão deve ser um percentual entre 0 e 100.", 400);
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
      : { commissionRate: percentualValido(commissionRate) })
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
    commissionRate: user.commissionRate
  };

  return serializedUser;
};

export default UpdateUserService;
