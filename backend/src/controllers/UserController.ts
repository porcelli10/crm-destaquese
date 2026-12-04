import { Request, Response } from "express";
import { getIO } from "../libs/socket";

import CheckSettingsHelper from "../helpers/CheckSettings";
import AppError from "../errors/AppError";

import CreateUserService from "../services/UserServices/CreateUserService";
import ListUsersService from "../services/UserServices/ListUsersService";
import UpdateUserService from "../services/UserServices/UpdateUserService";
import TrocarMinhaSenhaService from "../services/UserServices/TrocarMinhaSenhaService";
import ShowUserService from "../services/UserServices/ShowUserService";
import DeleteUserService from "../services/UserServices/DeleteUserService";
import SimpleListService from "../services/UserServices/SimpleListService";
import empresaDaListaDeUsuarios from "../helpers/empresaDaListaDeUsuarios";
import User from "../models/User";
import SetLanguageCompanyService from "../services/UserServices/SetLanguageCompanyService";
import {
  SalvarFotoDoUsuarioService,
  RemoverFotoDoUsuarioService
} from "../services/UserServices/UserAvatarService";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
};

type ListQueryParams = {
  companyId: string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { searchParam, pageNumber } = req.query as IndexQuery;
  const { companyId, profile } = req.user;

  const { users, count, hasMore } = await ListUsersService({
    searchParam,
    pageNumber,
    companyId,
    profile
  });

  return res.json({ users, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const {
    email,
    password,
    name,
    profile,
    companyId: bodyCompanyId,
    queueIds,
    whatsappId,
	allTicket,
    commissionRate,
    technicianCommissionRate,
    technicianCommissionBase,
    voipPhone,
    verTodasConversas
  } = req.body;
  let userCompanyId: number | null = null;

  let requestUser: User = null;

  if (req.user !== undefined) {
    const { companyId: cId } = req.user;
    userCompanyId = cId;
    requestUser = await User.findByPk(req.user.id);
  }

  const newUserCompanyId = bodyCompanyId || userCompanyId;

  if (req.url === "/signup") {
    if (await CheckSettingsHelper("userCreation") === "disabled") {
      throw new AppError("ERR_USER_CREATION_DISABLED", 403);
    }
  } else if (req.user?.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  } else if (newUserCompanyId !== req.user?.companyId && !requestUser?.super) {
    throw new AppError("ERR_NO_SUPER", 403);
  }

  const user = await CreateUserService({
    email,
    password,
    name,
    profile,
    companyId: newUserCompanyId,
    queueIds,
    whatsappId,
	allTicket,
    commissionRate,
    technicianCommissionRate,
    technicianCommissionBase,
    voipPhone,
    verTodasConversas: verTodasConversas === true,
    criadoPorSuper: Boolean(requestUser?.super)
  });

  const io = getIO();
  io.to(`company-${userCompanyId}-mainchannel`).emit(`company-${userCompanyId}-user`, {
    action: "create",
    user
  });

  return res.status(200).json(user);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { userId } = req.params;
  const { companyId, id: requestUserId } = req.user;

  // O super-admin administra usuários de qualquer empresa; os demais ficam
  // restritos à propria (`super` nao vem no JWT, entao le do banco).
  const requestUser = await User.findByPk(requestUserId);

  const user = await ShowUserService(
    userId,
    requestUser?.super ? undefined : companyId
  );

  return res.status(200).json(user);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { id: requestUserId, companyId } = req.user;
  const { userId } = req.params;
  const userData = req.body;

  const user = await UpdateUserService({
    userData,
    userId,
    companyId,
    requestUserId: +requestUserId
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-user`, {
    action: "update",
    user
  });

  return res.status(200).json(user);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { userId } = req.params;
  const { companyId, id: requestUserId } = req.user;

  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  // super-admin remove usuário de qualquer empresa: escopa pela empresa REAL do
  // alvo, mantendo o DeleteUserService sempre escopado (nunca sem companyId).
  const requestUser = await User.findByPk(requestUserId);
  let targetCompanyId = companyId;

  if (requestUser?.super) {
    const target = await ShowUserService(userId);
    targetCompanyId = target.companyId;
  }

  await DeleteUserService(userId, targetCompanyId);

  const io = getIO();
  io.to(`company-${targetCompanyId}-mainchannel`).emit(
    `company-${targetCompanyId}-user`,
    {
      action: "delete",
      userId
    }
  );

  return res.status(200).json({ message: "User deleted" });
};

/*
 * GET /users/list — todos os usuários da empresa, sem paginação.
 *
 * O `?companyId` da query só vale para o SUPER-ADMIN, e isso não é detalhe de
 * organização: sem a checagem, qualquer usuário logado de qualquer cliente
 * chamava `/users/list?companyId=<outra>` e recebia nome, e-mail e foto da
 * equipe inteira dela. Quem passa o parâmetro de propósito é o
 * `CompaniesManager`, que é tela de super-admin — os outros dois leitores
 * (filtro por atendente e Relatórios) chamam sem parâmetro nenhum.
 *
 * `super` não vem no JWT, então é lido do banco — o mesmo idioma do `show` e
 * do `update` logo acima. A regra em si mora em
 * `helpers/empresaDaListaDeUsuarios`, com teste: é decisão de isolamento entre
 * clientes, e o caso legítimo continua funcionando igual quando ela quebra.
 */
export const list = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.query;
  const { companyId: userCompanyId, id: requestUserId } = req.user;

  const requestUser = await User.findByPk(requestUserId);

  const users = await SimpleListService({
    companyId: empresaDaListaDeUsuarios(
      companyId,
      userCompanyId,
      Boolean(requestUser?.super)
    )
  });

  return res.status(200).json(users);
};

export const setLanguage = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {newLanguage} = req.params;

  if( newLanguage !== "pt" && newLanguage !== "en" && newLanguage !== "es" )
    throw new AppError("ERR_INTERNAL_SERVER_ERROR", 500);

  await SetLanguageCompanyService( companyId, newLanguage );

  return res.status(200).json({message: "Language updated successfully"});
}

/**
 * Foto do atendente. Quem decide se pode é o serviço — a regra ("o próprio ou
 * um admin da mesma empresa") mora num lugar só, junto do carregamento do
 * usuário-alvo, porque conferir permissão longe do dado é como se confere a
 * empresa errada.
 *
 * O socket manda o usuário INTEIRO, e não só a foto: o reducer da tela de
 * Usuários faz `state[i] = user`, ou seja, **substitui a linha**. Um payload
 * parcial apagaria nome, e-mail e perfil da tabela de quem estivesse com ela
 * aberta — e voltaria sozinho no F5, que é o tipo de defeito impossível de
 * reproduzir para reclamar.
 */
const avisarDaFoto = async (userId: string | number, companyId: number) => {
  const user = await ShowUserService(userId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-user`, {
    action: "update",
    user
  });
};

export const uploadAvatar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { userId } = req.params;
  const { id, companyId, profile } = req.user;

  const result = await SalvarFotoDoUsuarioService(
    userId,
    req.file as Express.Multer.File,
    { id: +id, companyId: +companyId, profile }
  );

  await avisarDaFoto(userId, +companyId);

  return res.status(200).json(result);
};

export const removeAvatar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { userId } = req.params;
  const { id, companyId, profile } = req.user;

  await RemoverFotoDoUsuarioService(userId, {
    id: +id,
    companyId: +companyId,
    profile
  });

  await avisarDaFoto(userId, +companyId);

  return res.status(200).json({ profilePicUrl: null });
};

/** `POST /users/me/password` — troca a própria senha (popup do primeiro acesso). */
export const trocarMinhaSenha = async (req: Request, res: Response): Promise<Response> => {
  const { novaSenha, senhaAtual } = req.body || {};
  // Visita com edição: o token é do admin do CLIENTE. Trocar a senha aqui
  // trocaria a senha dele — para isso existe "Redefinir senha" em Empresas.
  if (req.user.visitaEdicao) {
    throw new AppError("Na visita não dá para trocar a senha do cliente. Use \"Redefinir senha\" em Empresas.", 403);
  }
  await TrocarMinhaSenhaService({ userId: req.user.id, novaSenha, senhaAtual });
  return res.status(200).json({ ok: true });
};
