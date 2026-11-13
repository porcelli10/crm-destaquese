import { Request, Response } from "express";
import { getIO } from "../libs/socket";
import { removeWbot } from "../libs/wbot";
import { StartWhatsAppSession } from "../services/WbotServices/StartWhatsAppSession";

import CreateWhatsAppService from "../services/WhatsappService/CreateWhatsAppService";
import DeleteWhatsAppService from "../services/WhatsappService/DeleteWhatsAppService";
import ListWhatsAppsService from "../services/WhatsappService/ListWhatsAppsService";
import ShowWhatsAppService from "../services/WhatsappService/ShowWhatsAppService";
import UpdateWhatsAppService from "../services/WhatsappService/UpdateWhatsAppService";
import { deleteInstance } from "../services/UazapiServices/uazapiApi";
import { stopUazapiPoller } from "../services/UazapiServices/StartUazapiSession";
import { logger } from "../utils/logger";
import AppError from "../errors/AppError";
import EstadoDoHistoricoService, {
  EstadoDoHistorico
} from "../services/WABAServices/EstadoDoHistoricoService";
import { HISTORICO } from "../helpers/historySync";
import PedirDadosDoAppService from "../services/WABAServices/PedirDadosDoAppService";
import RegistrarNumeroNaNuvemService from "../services/WABAServices/RegistrarNumeroNaNuvemService";

interface WhatsappData {
  name: string;
  queueIds: number[];
  companyId: number;
  greetingMessage?: string;
  complationMessage?: string;
  outOfHoursMessage?: string;
  ratingMessage?: string;
  status?: string;
  isDefault?: boolean;
  token?: string;
  //sendIdQueue?: number;
  //timeSendQueue?: number;
  transferQueueId?: number;
  timeToTransfer?: number;  
  promptId?: number;
  maxUseBotQueues?: number;
  timeUseBotQueues?: number;
  expiresTicket?: number;
  expiresInactiveMessage?: string;
  integrationId?: number;
  channel?: string;
  officialWabaId?: string;
  officialPhoneNumberId?: string;
  officialAccessToken?: string;
  officialVerifyToken?: string;
  officialApiVersion?: string;
  somentePonte?: boolean;
  hubToken?: string;
  hubChannel?: string;
  hubFrom?: string;
  // Instagram: só o handle de uso único devolvido pelo callback. O token e os
  // ids da conta vêm com ele, do Redis — nunca do corpo da requisição.
  instagramConnectHandle?: string;
  /** Telegram: token colado pelo admin. Validado e trocado por credenciais no servidor; nunca volta pela API. */
  telegramBotToken?: string;
  /** Messenger: handle de uso único + a Página escolhida. O token da Página fica no servidor. */
  messengerConnectHandle?: string;
  messengerPageId?: string;
  iasolutionToken?: string;
  pipelineId?: number | string | null;
  importGroups?: boolean;
}

interface QueryParams {
  session?: number | string;
}

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { session } = req.query as QueryParams;
  const whatsapps = await ListWhatsAppsService({ companyId, session });

  return res.status(200).json(whatsapps);
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const {
    name,
    status,
    isDefault,
    greetingMessage,
    complationMessage,
    outOfHoursMessage,
    queueIds,
    token,
    //timeSendQueue,
    //sendIdQueue,
	  transferQueueId,
	  timeToTransfer,
    promptId,
    maxUseBotQueues,
    timeUseBotQueues,
    expiresTicket,
    expiresInactiveMessage,
    integrationId,
    channel,
    officialWabaId,
    officialPhoneNumberId,
    officialAccessToken,
    officialVerifyToken,
    officialApiVersion,
    somentePonte,
    hubToken,
    hubChannel,
    hubFrom,
    instagramConnectHandle,
    telegramBotToken,
    messengerConnectHandle,
    messengerPageId,
    iasolutionToken,
    importGroups,
    pipelineId
  }: WhatsappData = req.body;
  const { companyId } = req.user;

  const { whatsapp, oldDefaultWhatsapp } = await CreateWhatsAppService({
    pipelineId,
    name,
    status,
    isDefault,
    greetingMessage,
    complationMessage,
    outOfHoursMessage,
    queueIds,
    companyId,
    token,
    //timeSendQueue,
    //sendIdQueue,
	  transferQueueId,
	  timeToTransfer,
    promptId,
    maxUseBotQueues,
    timeUseBotQueues,
    expiresTicket,
    expiresInactiveMessage,
    integrationId,
    channel,
    officialWabaId,
    officialPhoneNumberId,
    officialAccessToken,
    officialVerifyToken,
    officialApiVersion,
    somentePonte,
    hubToken,
    hubChannel,
    hubFrom,
    instagramConnectHandle,
    telegramBotToken,
    messengerConnectHandle,
    messengerPageId,
    iasolutionToken,
    importGroups
  });

  StartWhatsAppSession(whatsapp, companyId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-whatsapp`, {
    action: "update",
    whatsapp
  });

  if (oldDefaultWhatsapp) {
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-whatsapp`, {
      action: "update",
      whatsapp: oldDefaultWhatsapp
    });
  }

  return res.status(200).json(whatsapp);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;
  const { session } = req.query;

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId, session);

  return res.status(200).json(whatsapp);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params;
  const whatsappData = req.body;
  const { companyId } = req.user;

  const { whatsapp, oldDefaultWhatsapp } = await UpdateWhatsAppService({
    whatsappData,
    whatsappId,
    companyId
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-whatsapp`, {
    action: "update",
    whatsapp
  });

  if (oldDefaultWhatsapp) {
    io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-whatsapp`, {
      action: "update",
      whatsapp: oldDefaultWhatsapp
    });
  }

  return res.status(200).json(whatsapp);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  // Canal uazapi: para o polling e deleta a instância no servidor uazapi.
  if (whatsapp.channel === "uazapi") {
    stopUazapiPoller(+whatsappId);
    if (whatsapp.uazapiToken) {
      try {
        await deleteInstance(whatsapp.uazapiToken);
      } catch (err) {
        logger.warn(`Falha ao deletar instância uazapi (wpp ${whatsappId}): ${err}`);
      }
    }
  }

  await DeleteWhatsAppService(whatsappId);
  removeWbot(+whatsappId);

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-whatsapp`, {
    action: "delete",
    whatsappId: +whatsappId
  });

  return res.status(200).json({ message: "Whatsapp deleted." });
};

/**
 * Traduz "não dá para pedir" no motivo exato, porque as atitudes são opostas:
 * quem já importou vai procurar as conversas na tela; quem perdeu a janela
 * precisa saber que não adianta tentar de novo.
 */
const motivoDeNaoPoderPedir = (estado: EstadoDoHistorico): string => {
  switch (estado.status) {
    case HISTORICO.RECEBIDO:
      return "ERR_HISTORY_ALREADY_IMPORTED";
    case HISTORICO.PEDIDO:
      return "ERR_HISTORY_ALREADY_REQUESTED";
    case HISTORICO.RECUSADO:
      return "ERR_HISTORY_DECLINED";
    default:
      break;
  }
  if (!estado.janelaAberta) return "ERR_HISTORY_WINDOW_CLOSED";
  return "ERR_HISTORY_SYNC_NOT_AVAILABLE";
};

/**
 * Em que pé está a importação do histórico do app (Coexistência).
 *
 * A tela usa isto para decidir entre mostrar o botão ou explicar por que ele
 * não está lá. Quem decide é o backend — ver `EstadoDoHistoricoService`.
 */
export const historySyncState = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  return res.status(200).json(EstadoDoHistoricoService(whatsapp));
};

/**
 * Pede o histórico à Meta para uma conexão já criada.
 *
 * Existe para o caso em que o pedido automático da criação falhou (rede, token
 * sem escopo) e ainda há janela — sem isto, uma falha transitória deixaria as
 * 24h passarem sem que ninguém pudesse tentar de novo.
 *
 * Só admin: a importação escreve meses de conversa na base da empresa.
 */
export const requestHistorySync = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  const antes = EstadoDoHistoricoService(whatsapp);
  if (!antes.podePedir) {
    // O motivo importa: "já importei" e "não dá mais" levam a atitudes
    // opostas, e uma mensagem só para os dois casos fez um cliente achar que
    // a importação tinha falhado quando ela havia acabado de dar certo.
    throw new AppError(motivoDeNaoPoderPedir(antes), 400);
  }

  // Aqui é síncrono, ao contrário da criação: quem clicou está olhando a tela
  // e precisa saber se o pedido foi aceito.
  await PedirDadosDoAppService(whatsapp);
  await whatsapp.reload();

  return res.status(200).json(EstadoDoHistoricoService(whatsapp));
};

/**
 * Registra o número na Cloud API — o passo que TIRA o número do app do celular.
 *
 * Ele já foi automático, dentro do Embedded Signup, decidido pelo evento que a
 * Meta devolve. Virou um botão em 2026-09-02 porque a Meta deprecia o Embedded
 * Signup v2/v3 em 15/10/2026 e o featureType de coexistência passa a cair no
 * fluxo padrão: o evento voltaria `FINISH` para todo mundo e cada conexão nova
 * derrubaria o WhatsApp do celular do cliente, calada.
 *
 * Só admin, e **exige confirmação explícita no corpo**. Não é zelo: a tela já
 * pergunta, mas um botão mal ligado, ou uma chamada repetida por engano, custa o
 * atendimento de uma loja que responde pelo aparelho — e não tem desfazer. Um
 * `POST` sem corpo não pode ser suficiente para isso.
 */
export const registerCloud = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  if (req.body?.confirmo !== true) {
    throw new AppError(
      "Confirmação obrigatória: registrar o número na nuvem desconecta o app WhatsApp Business do celular, e não há como desfazer.",
      400
    );
  }

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  await RegistrarNumeroNaNuvemService(whatsapp);
  await whatsapp.reload();

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-whatsapp`, {
    action: "update",
    whatsapp
  });

  return res.status(200).json(whatsapp);
};
