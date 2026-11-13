import * as Yup from "yup";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Pipeline from "../../models/Pipeline";
import ShowWhatsAppService from "./ShowWhatsAppService";
import AssociateWhatsappQueue from "./AssociateWhatsappQueue";
import { ResgatarPagina } from "../MessengerServices/MessengerConnectService";
import {
  prepararCredenciais,
  registrarAntesDeGravar
} from "../TelegramServices/TelegramConnectService";
import { ResgatarConexaoPendente } from "../InstagramServices/InstagramConnectService";

interface WhatsappData {
  name?: string;
  status?: string;
  session?: string;
  isDefault?: boolean;
  greetingMessage?: string;
  complationMessage?: string;
  outOfHoursMessage?: string;
  ratingMessage?: string;
  queueIds?: number[];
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
  officialCoexistence?: boolean;
  somentePonte?: boolean;
  /** Em qual funil nasce o lead que chegar por esta conexão. */
  pipelineId?: number | null;
  hubToken?: string;
  hubChannel?: string;
  hubFrom?: string;
  /**
   * Presente só quando o usuário reconectou a conta nesta edição. Ausente é o
   * caso normal — editar nome ou filas de uma conexão de Instagram não deve
   * mexer no token.
   */
  instagramConnectHandle?: string;
  /** Telegram: token colado pelo admin. Validado e trocado por credenciais no servidor; nunca volta pela API. */
  telegramBotToken?: string;
  messengerConnectHandle?: string;
  messengerPageId?: string;
  iasolutionToken?: string;
  importGroups?: boolean;
}

interface Request {
  whatsappData: WhatsappData;
  whatsappId: string;
  companyId: number;
}

interface Response {
  whatsapp: Whatsapp;
  oldDefaultWhatsapp: Whatsapp | null;
}

/*
 * Campos que são INTEIRO no banco e que a tela pode mandar como string vazia.
 *
 * O Select do funil usa "" para dizer "funil padrão da empresa" — é o valor
 * que o MUI precisa para o campo continuar controlado —, e os campos
 * numéricos ficam "" quando alguém apaga o conteúdo. Os dois chegam inteiros
 * no corpo do PUT, e o Postgres recusa com `invalid input syntax for type
 * integer: ""` (22P02), derrubando o salvamento da conexão INTEIRA.
 *
 * Não é caso de borda: em 2026-08-27, 20 das 21 conexões estavam com o funil
 * nulo, então `pipelineId` saía "" em TODA edição e qualquer gravação
 * naquelas conexões falhava. O sintoma que chegou foi "não consigo salvar a
 * integração na conexão" — a integração era só a única coisa que a pessoa
 * tinha mexido, e por isso a única, junto do funil, a entrar no SET.
 *
 * A conversão fica no SERVIDOR de propósito. A aba que já está aberta segue
 * com o bundle antigo mandando "", e regra que mora só no navegador não é
 * regra.
 *
 * `undefined` continua `undefined`: o Sequelize descarta campo indefinido
 * antes do update, e é isso que faz uma tela que não conhece o campo
 * continuar salvando sem apagar o que já está gravado.
 */
const CAMPOS_INTEIROS = [
  "promptId",
  "integrationId",
  "pipelineId",
  "transferQueueId",
  "timeToTransfer",
  "maxUseBotQueues",
  "timeUseBotQueues",
  "expiresTicket"
];

const semStringVazia = (dados: any): any => {
  const saida = { ...dados };
  CAMPOS_INTEIROS.forEach(campo => {
    if (saida[campo] === "") saida[campo] = null;
  });
  return saida;
};

const UpdateWhatsAppService = async ({
  whatsappData,
  whatsappId,
  companyId
}: Request): Promise<Response> => {
  const schema = Yup.object().shape({
    name: Yup.string().min(2),
    status: Yup.string(),
    isDefault: Yup.boolean()
  });

  const {
    name,
    status,
    isDefault,
    session,
    greetingMessage,
    complationMessage,
    outOfHoursMessage,
    ratingMessage,
    queueIds = [],
    token,
    //timeSendQueue,
    //sendIdQueue = null,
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
    pipelineId,
    hubToken,
    hubChannel,
    hubFrom,
    instagramConnectHandle,
    telegramBotToken,
    messengerConnectHandle,
    messengerPageId,
    iasolutionToken,
    importGroups
  } = whatsappData;

  try {
    await schema.validate({ name, status, isDefault });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  if (queueIds.length > 1 && !greetingMessage) {
    throw new AppError("ERR_WAPP_GREETING_REQUIRED");
  }

  let oldDefaultWhatsapp: Whatsapp | null = null;

  if (isDefault) {
    oldDefaultWhatsapp = await Whatsapp.findOne({
      where: {
        isDefault: true,
        id: { [Op.not]: whatsappId },
        companyId
      }
    });
    if (oldDefaultWhatsapp) {
      await oldDefaultWhatsapp.update({ isDefault: false });
    }
  }

  const whatsapp = await ShowWhatsAppService(whatsappId, companyId);

  // Só sobrescreve as credenciais do Instagram quando o usuário reconectou de
  // fato. Sem esta guarda, salvar uma edição qualquer apagaria o token — e o
  // sintoma seria "parou de funcionar depois que mexi no nome".
  const instagramCredenciais = instagramConnectHandle
    ? await ResgatarConexaoPendente(companyId, instagramConnectHandle)
    : null;

  if (instagramConnectHandle && !instagramCredenciais) {
    throw new AppError(
      "A autorização do Instagram expirou. Clique em Conectar com Instagram novamente antes de salvar.",
      400
    );
  }

  // Telegram: só troca as credenciais quando um token novo foi colado. Salvar
  // outra edição qualquer (nome, filas) não pode apagar o bot.
  let telegramCredenciais: any = null;
  if (telegramBotToken && whatsapp.channel === "telegram") {
    telegramCredenciais = await prepararCredenciais(
      telegramBotToken,
      whatsapp.id
    );
    await registrarAntesDeGravar(whatsapp.id, telegramCredenciais);
  }

  // Messenger: só troca a Página quando o admin reconectou de fato (handle novo).
  let messengerCredenciais: any = null;
  if (messengerConnectHandle && whatsapp.channel === "messenger") {
    messengerCredenciais = await ResgatarPagina(
      companyId,
      messengerConnectHandle,
      messengerPageId,
      whatsapp.id
    );
    if (!messengerCredenciais) {
      throw new AppError(
        "A autorização do Facebook expirou. Clique em Conectar com o Facebook novamente antes de salvar.",
        400
      );
    }
  }

  // O funil tem de ser desta empresa (um id solto mandaria os cards para o
  // quadro de outro cliente do CRM).
  if (pipelineId) {
    const funil = await Pipeline.findOne({
      where: { id: Number(pipelineId), companyId },
      attributes: ["id"]
    });
    if (!funil) throw new AppError("Funil não encontrado nesta empresa.", 400);
  }

  await whatsapp.update(
    semStringVazia({
      name,
      status,
      session,
      greetingMessage,
      complationMessage,
      outOfHoursMessage,
      ratingMessage,
      isDefault,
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
      officialCoexistence,
      somentePonte,
      // `undefined` não mexe no funil da conexão — é o que faz a tela que
      // ainda não conhece funil continuar salvando sem apagar a escolha de
      // quem já configurou. O "" do Select vira NULL no `semStringVazia`
      // acima, e não chega cru ao Postgres.
      ...(pipelineId === undefined ? {} : { pipelineId }),
      hubToken,
      hubChannel,
      hubFrom,
      // Reautorizar a conta é reconectar: sem isto uma conexão de Instagram
      // desconectada pelo botão ficaria DISCONNECTED com token novo, e a
      // tela ofereceria "Tentar novamente" para uma conta que já voltou.
      ...(instagramCredenciais ? { ...instagramCredenciais, status: "CONNECTED" } : {}),
      ...(telegramCredenciais
        ? { ...telegramCredenciais, status: "CONNECTED" }
        : {}),
      ...(messengerCredenciais
        ? { ...messengerCredenciais, status: "CONNECTED" }
        : {}),
      iasolutionToken,
      importGroups
    })
  );

  await AssociateWhatsappQueue(whatsapp, queueIds);

  return { whatsapp, oldDefaultWhatsapp };
};

export default UpdateWhatsAppService;
