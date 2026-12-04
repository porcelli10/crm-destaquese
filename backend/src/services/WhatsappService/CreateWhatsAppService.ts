import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Pipeline from "../../models/Pipeline";
import AssociateWhatsappQueue from "./AssociateWhatsappQueue";
import { ResgatarConexaoPendente } from "../InstagramServices/InstagramConnectService";
import { ResgatarPagina } from "../MessengerServices/MessengerConnectService";
import {
  prepararCredenciais,
  registrarOuFalhar
} from "../TelegramServices/TelegramConnectService";
import PedirDadosDoAppService from "../WABAServices/PedirDadosDoAppService";
import { instalarReagendamentoSemEsperar } from "../MessageFunnelServices/InstalarFunilDeReagendamentoService";
import { instalarTemplateDaOsSemEsperar } from "../ServiceOrderServices/InstalarTemplateDaOsService";
import { logger } from "../../utils/logger";

interface Request {
  name: string;
  companyId: number;
  queueIds?: number[];
  greetingMessage?: string;
  complationMessage?: string;
  outOfHoursMessage?: string;
  ratingMessage?: string;
  status?: string;
  isDefault?: boolean;
  token?: string;
  provider?: string;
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
  officialCoexistence?: boolean;
  somentePonte?: boolean;
  hubToken?: string;
  hubChannel?: string;
  hubFrom?: string;
  instagramUserId?: string;
  instagramUsername?: string;
  /**
   * Chave de uso único devolvida pelo callback do Instagram. O token NÃO vem
   * do formulário: quem o guarda é o Redis, e ele é resgatado aqui no servidor.
   */
  instagramConnectHandle?: string;
  /** Telegram: token colado pelo admin. Validado e trocado por credenciais no servidor; nunca volta pela API. */
  telegramBotToken?: string;
  /** Messenger: handle de uso único do callback + a Página escolhida. O token da Página vem do Redis. */
  messengerConnectHandle?: string;
  messengerPageId?: string;
  iasolutionToken?: string;
  uazapiToken?: string;
  uazapiInstanceId?: string;
  importGroups?: boolean;
  /** O funil onde os cards desta conexão nascem; vazio = o padrão da empresa. */
  pipelineId?: number | string | null;
}

interface Response {
  whatsapp: Whatsapp;
  oldDefaultWhatsapp: Whatsapp | null;
}

const CreateWhatsAppService = async ({
  pipelineId,
  name,
  status = "OPENING",
  queueIds = [],
  greetingMessage,
  complationMessage,
  outOfHoursMessage,
  ratingMessage,
  isDefault = false,
  companyId,
  token = "",
  provider = "beta",
  //timeSendQueue,
  //sendIdQueue,
  transferQueueId,
  timeToTransfer,    
  promptId,
  maxUseBotQueues = 3,
  timeUseBotQueues = 0,
  expiresTicket = 0,
  expiresInactiveMessage = "",
  integrationId = null,
  channel = "baileys",
  officialWabaId = null,
  officialPhoneNumberId = null,
  officialAccessToken = null,
  officialVerifyToken = null,
  officialApiVersion = "v21.0",
  officialCoexistence = true,
  somentePonte = false,
  hubToken = null,
  hubChannel = null,
  hubFrom = null,
  instagramUserId = null,
  instagramUsername = null,
  instagramConnectHandle = null,
  telegramBotToken = null,
  messengerConnectHandle = null,
  messengerPageId = null,
  iasolutionToken = null,
  uazapiToken = null,
  uazapiInstanceId = null,
  importGroups = false
}: Request): Promise<Response> => {

  /*
   * O teto de conexões por plano saiu em 2026-08-17, com a aposentadoria do
   * controle de assinatura dentro do CRM. Ele lia `company.plan.connections`,
   * que é nulo na empresa cadastrada sem plano — o normal daqui em diante.
   */

  const schema = Yup.object().shape({
    name: Yup.string()
      .required()
      .min(2)
      .test(
        "Check-name",
        "Esse nome já está sendo utilizado por outra conexão",
        async value => {
          if (!value) return false;
          const nameExists = await Whatsapp.findOne({
            where: { name: value }
          });
          return !nameExists;
        }
      ),
    isDefault: Yup.boolean().required()
  });

  try {
    await schema.validate({ name, status, isDefault });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const whatsappFound = await Whatsapp.findOne({ where: { companyId } });

  isDefault = !whatsappFound;

  let oldDefaultWhatsapp: Whatsapp | null = null;

  if (isDefault) {
    oldDefaultWhatsapp = await Whatsapp.findOne({
      where: { isDefault: true, companyId }
    });
    if (oldDefaultWhatsapp) {
      await oldDefaultWhatsapp.update({ isDefault: false, companyId });
    }
  }

  if (queueIds.length > 1 && !greetingMessage) {
    throw new AppError("ERR_WAPP_GREETING_REQUIRED");
  }

  // Instagram: o token nunca chega pelo formulário. O que vem é um handle de
  // uso único, trocado aqui pela credencial que o callback guardou no Redis.
  // Recusar a criação quando o handle não resolve é de propósito: uma conexão
  // de Instagram sem token salva bonitinho e não envia nem recebe nada.
  const instagramCredenciais =
    channel === "instagram"
      ? await (async () => {
          const credenciais = await ResgatarConexaoPendente(
            companyId,
            instagramConnectHandle
          );
          if (!credenciais) {
            throw new AppError(
              "A autorização do Instagram expirou. Clique em Conectar com Instagram novamente antes de salvar.",
              400
            );
          }
          return credenciais;
        })()
      : {};

  // Telegram: o token vem do formulário, mas é validado no Telegram (getMe) e
  // trocado por credenciais antes de gravar. Conexão de Telegram sem token
  // salvaria bonita e não receberia nem enviaria nada.
  let telegramCredenciais = {};
  if (channel === "telegram") {
    if (!telegramBotToken) {
      throw new AppError(
        "Cole o token do bot do Telegram (entregue pelo @BotFather) antes de salvar.",
        400
      );
    }
    telegramCredenciais = await prepararCredenciais(telegramBotToken);
  }

  // Messenger: o token da Página nunca chega pelo formulário; vem do Redis.
  const messengerCredenciais =
    channel === "messenger"
      ? await (async () => {
          const cred = await ResgatarPagina(
            companyId,
            messengerConnectHandle,
            messengerPageId
          );
          if (!cred) {
            throw new AppError(
              "A autorização do Facebook expirou. Clique em Conectar com o Facebook novamente antes de salvar.",
              400
            );
          }
          return cred;
        })()
      : {};

  if (token !== null && token !== "") {
    const tokenSchema = Yup.object().shape({
      token: Yup.string()
        .required()
        .min(2)
        .test(
          "Check-token",
          "This whatsapp token is already used.",
          async value => {
            if (!value) return false;
            const tokenExists = await Whatsapp.findOne({
              where: { token: value }
            });
            return !tokenExists;
          }
        )
    });

    try {
      await tokenSchema.validate({ token });
    } catch (err: any) {
      throw new AppError(err.message);
    }
  }

  // O funil tem de ser DESTA empresa: um id solto poria os cards dela no
  // quadro de outro cliente do CRM. Vazio ou "" = o padrão da empresa.
  let funil: number | null = null;
  if (pipelineId !== undefined && pipelineId !== null && pipelineId !== "") {
    const achado = await Pipeline.findOne({
      where: { id: Number(pipelineId), companyId },
      attributes: ["id"]
    });
    if (!achado) throw new AppError("Funil não encontrado nesta empresa.", 400);
    funil = achado.id;
  }

  const whatsapp = await Whatsapp.create(
    {
      pipelineId: funil,
      name,
      status,
      greetingMessage,
      complationMessage,
      outOfHoursMessage,
      ratingMessage,
      isDefault,
      companyId,
      token,
      provider,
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
      officialCoexistence,
      somentePonte,
      hubToken,
      hubChannel,
      hubFrom,
      ...instagramCredenciais,
      ...telegramCredenciais,
      ...messengerCredenciais,
      iasolutionToken,
      uazapiToken,
      uazapiInstanceId,
      importGroups
    },
    { include: ["queues"] }
  );

  await AssociateWhatsappQueue(whatsapp, queueIds);

  // Telegram: o endereço do webhook leva o id da conexão, por isso só agora.
  // Se o Telegram recusar, a linha é desfeita: ficaria uma conexão que parece
  // conectada e nunca recebe.
  if (channel === "telegram") {
    try {
      await registrarOuFalhar(whatsapp);
    } catch (err) {
      await whatsapp.destroy();
      throw err;
    }
  }

  // Coexistência: pede os contatos e o histórico do app do celular. Tem de ser
  // AGORA — a Meta dá 24h a partir do onboarding, e depois disso só com
  // offboard e um Embedded Signup novo. Não derruba a criação se falhar.
  //
  // Conexão só ponte (SaaS de agentes) não pede: o histórico viria parar aqui.
  if (!whatsapp.somentePonte) {
    PedirDadosDoAppService(whatsapp).catch(err =>
      logger.error(`PedirDadosDoAppService error: ${err}`)
    );
  }

  // Modelo "Reagendamento" (2026-11-18): os três templates da coluna "Não
  // compareceu" nascem com a conexão, e o funil é ligado à coluna. Sem esperar:
  // a Meta leva segundos por template, e a criação não pode esperar por isso.
  if (channel === "official" && !whatsapp.somentePonte) {
    // Junto vai o `pronto_retirada` (sem endereço), o aviso de O.S. pronta.
    instalarReagendamentoSemEsperar(companyId, {
      whatsappId: whatsapp.id,
      comProntoRetirada: true,
      // e o `avaliacao_google`, se o cadastro da empresa tiver o link.
      comAvaliacaoGoogle: true
    });
    // E o template da O.S. (PDF no cabeçalho), que nasce já configurado.
    instalarTemplateDaOsSemEsperar(companyId, whatsapp.id);
  }

  return { whatsapp, oldDefaultWhatsapp };
};

export default CreateWhatsAppService;
