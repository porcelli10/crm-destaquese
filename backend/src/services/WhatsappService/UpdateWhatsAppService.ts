import * as Yup from "yup";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import ShowWhatsAppService from "./ShowWhatsAppService";
import AssociateWhatsappQueue from "./AssociateWhatsappQueue";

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
  hubToken?: string;
  hubChannel?: string;
  hubFrom?: string;
  instagramUserId?: string;
  instagramPageId?: string;
  instagramAccessToken?: string;
  instagramUsername?: string;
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
    hubToken,
    hubChannel,
    hubFrom,
    instagramUserId,
    instagramPageId,
    instagramAccessToken,
    instagramUsername,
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

  await whatsapp.update({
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
    hubToken,
    hubChannel,
    hubFrom,
    instagramUserId,
    instagramPageId,
    instagramAccessToken,
    instagramUsername,
    iasolutionToken,
    importGroups
  });

  await AssociateWhatsappQueue(whatsapp, queueIds);

  return { whatsapp, oldDefaultWhatsapp };
};

export default UpdateWhatsAppService;
