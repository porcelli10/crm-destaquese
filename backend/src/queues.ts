import * as Sentry from "@sentry/node";
import VerificarLigacoesService from "./services/VoipServices/VerificarLigacoesService";
import BullQueue from "bull";
import { MessageData, SendMessage } from "./helpers/SendMessage";
import Whatsapp from "./models/Whatsapp";
import { logger } from "./utils/logger";
import moment from "moment";
import { atrasoAteOHorario, autorDoAgendamento } from "./helpers/envioAgendado";
import Schedule from "./models/Schedule";
import Contact from "./models/Contact";
import { Op, QueryTypes, Sequelize } from "sequelize";
import GetDefaultWhatsApp from "./helpers/GetDefaultWhatsApp";
import Campaign from "./models/Campaign";
import ContactList from "./models/ContactList";
import ContactListItem from "./models/ContactListItem";
import { isEmpty, isNil, isArray } from "lodash";
import CampaignSetting from "./models/CampaignSetting";
import CampaignShipping from "./models/CampaignShipping";
import SendSmsService from "./services/SmsServices/SendSmsService";
import CampaignChannel from "./models/CampaignChannel";
import funilQueue from "./libs/funilQueue";
import DispararPassoDoFunilService from "./services/MessageFunnelServices/DispararPassoDoFunilService";
import automacaoAdiadaQueue from "./libs/automacaoAdiadaQueue";
import EnviarPesquisaAgendadaService from "./services/SatisfactionSurveyServices/EnviarPesquisaAgendadaService";
import { JOB_PESQUISA_AGENDADA } from "./services/SatisfactionSurveyServices/EnviarPesquisaPorColunaService";
import {
  conferirFunilConcluido,
  JOB_FUNIL_CONCLUIDO
} from "./services/MessageFunnelServices/DispararAutomacaoDeFunilConcluidoService";
import RunRecurringAutomationsService from "./services/KanbanAutomationServices/RunRecurringAutomationsService";
import RunClientWaitingAutomationsService from "./services/KanbanAutomationServices/RunClientWaitingAutomationsService";
import AvisarSuporteEsperandoService from "./services/TicketServices/AvisarSuporteEsperandoService";
import AvisarLembreteKanbanService from "./services/CompanyServices/AvisarLembreteKanbanService";
import { INTERVALO_DO_MONITOR_MIN } from "./services/KanbanAutomationServices/recorrencia";
import ExecutarAutomacaoAdiadaService, {
  JOB_ADIADO
} from "./services/KanbanAutomationServices/AdiarParaExpedienteService";
import {
  alcancaContato,
  atrasoEmMs,
  CanalDaCampanha,
  lerCardsDoCarrossel
} from "./helpers/canaisDaCampanha";
import { contarEnviosEsperados } from "./services/CampaignService/RelatorioDaCampanhaService";
import {
  atrasoDoContato,
  deslocamentoDoContato,
  inicioDaCampanha
} from "./helpers/ritmoDaCampanha";
import {
  jobAindaVaiRodar,
  planoDeProcessamento
} from "./helpers/retomadaDaCampanha";
import {
  enviarEmailDaCampanha,
  enviarWhatsappDaCampanha
} from "./services/CampaignService/EnviarPorCanalService";
import {
  materializarPublico,
  lerVariaveis
} from "./services/CampaignService/PublicoDaCampanhaService";
import { resolverVariaveisDaCampanha } from "./helpers/variaveisDaCampanha";
import GetWhatsappWbot from "./helpers/GetWhatsappWbot";
import sequelize from "./database";
import { getMessageOptions } from "./services/WbotServices/SendWhatsAppMedia";
import { getIO } from "./libs/socket";
import path from "path";
import User from "./models/User";
import Company from "./models/Company";
import Plan from "./models/Plan";
import Ticket from "./models/Ticket";
import ShowFileService from "./services/FileServices/ShowService";
import FilesOptions from './models/FilesOptions';
import { addSeconds, differenceInSeconds } from "date-fns";
import formatBody from "./helpers/Mustache";
import { ClosedAllOpenTickets } from "./services/WbotServices/wbotClosedTickets";
import RunIdleAutomationsService from "./services/KanbanAutomationServices/RunIdleAutomationsService";
import { VerificarPresencaNoAgendamento } from "./services/KanbanServices/PresencaNoAgendamentoService";
import DespausarAgenteInativoService from "./services/TicketServices/DespausarAgenteInativoService";
import ReacenderNaoLidaService from "./services/TicketServices/ReacenderNaoLidaService";
import AvisarTarefasVencendoService from "./services/TaskServices/AvisarTarefasVencendoService";
import AvisarSituacaoDaOsGestaoClickService from "./services/GestaoClickServices/AvisarSituacaoDaOsGestaoClickService";
import { executarReguaDeTodasAsEmpresas as ExecutarReguaDeTodasAsEmpresas } from "./services/FinancialServices/ExecutarReguaDeCobrancaService";
import { enviarAniversariosDeTodasAsEmpresas as EnviarAniversariosDeTodasAsEmpresas } from "./services/ContactServices/EnviarAniversarioService";
import EnviarFollowupDaOsService from "./services/ServiceOrderServices/EnviarFollowupDaOsService";
import EnviarLembretesDaOsService from "./services/ServiceOrderServices/EnviarLembretesDaOsService";
import { RenovarTokensInstagramService } from "./services/InstagramServices/InstagramConnectService";
import VerificarTokensInstagramService from "./services/InstagramServices/VerificarTokensInstagramService";
import ShowTicketService from "./services/TicketServices/ShowTicketService";
import EnviarTemplateAgendadoService from "./services/ScheduleServices/EnviarTemplateAgendadoService";
import SendWhatsAppMessage from "./services/WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "./services/WbotServices/SendWhatsAppMedia";
import { lookup } from "mime-types";


const nodemailer = require('nodemailer');
const CronJob = require('cron').CronJob;

import StockIntegration from "./models/StockIntegration";
import SincronizarComMlcService from "./services/StockServices/SincronizarComMlcService";
import SincronizarComNexService from "./services/StockServices/SincronizarComNexService";
import SincronizarComSmartposService from "./services/StockServices/SincronizarComSmartposService";
import SincronizarComGestaoClickService from "./services/StockServices/SincronizarComGestaoClickService";
import SincronizarComVirabcService from "./services/StockServices/SincronizarComVirabcService";
import { ResumoDaSincronizacao } from "./services/StockServices/SincronizarEstoqueService";
import { planejarSincronizacao } from "./services/StockServices/origemDaSincronizacao";
import {
  PROVIDER_MLC,
  PROVIDER_NEX,
  PROVIDER_SMARTPOS,
  PROVIDER_GESTAOCLICK,
  PROVIDER_VIRABC
} from "./services/StockServices/StockIntegrationService";
import PreencherOutrasUnidadesService from "./services/StockServices/PreencherOutrasUnidadesService";

const connection = process.env.REDIS_URI || "";
const limiterMax = process.env.REDIS_OPT_LIMITER_MAX || 1;
const limiterDuration = process.env.REDIS_OPT_LIMITER_DURATION || 3000;

interface ProcessCampaignData {
  id: number;
  delay: number;
}

interface PrepareContactData {
  contactId: number;
  campaignId: number;
  delay: number;
  variables: any[];
}

interface DispatchCampaignData {
  campaignId: number;
  campaignShippingId: number;
  contactListItemId: number;
}

export const userMonitor = new BullQueue("UserMonitor", connection);

export const queueMonitor = new BullQueue("QueueMonitor", connection);

export const messageQueue = new BullQueue("MessageQueue", connection, {
  limiter: {
    max: limiterMax as number,
    duration: limiterDuration as number
  }
});

export const scheduleMonitor = new BullQueue("ScheduleMonitor", connection);
export const sendScheduledMessages = new BullQueue(
  "SendScheduledMessages",
  connection
);

export const campaignQueue = new BullQueue("CampaignQueue", connection);

export const kanbanAutomationMonitor = new BullQueue(
  "KanbanAutomationMonitor",
  connection
);

/*
 * Saldo das outras unidades: uma passada por noite no catálogo inteiro.
 *
 * Existe para o número APARECER na tela de Estoque sem ninguém clicar. Ele só
 * pode vir do endpoint de detalhe do Minha Loja Conectada, que atende UM
 * produto por chamada com teto de 60 por minuto — 5 mil produtos levam ~2h30
 * no ritmo real medido (33/min). Por isso é job de madrugada, e nunca algo
 * disparado quando a tela carrega.
 */
export const outrasUnidadesMonitor = new BullQueue(
  "OutrasUnidadesMonitor",
  connection
);

// Renovação dos tokens do Instagram Direct. Diferente de todo o resto, aqui a
// credencial expira sozinha: o token do Instagram Login vale 60 dias, e sem
// este job a conexão para de funcionar dois meses depois de criada, num dia em
// que ninguém mexeu em nada.
export const instagramTokenMonitor = new BullQueue(
  "InstagramTokenMonitor",
  connection
);

/*
 * Despausa o agente de IA no contato cujo atendimento esfriou.
 *
 * Fila própria, e não uma carona no `userMonitor` (que roda de minuto em
 * minuto): aqui cada rodada pode devolver dezenas de atendimentos, e cada
 * devolução dispara um webhook para o agente. Misturar com um job de um minuto
 * transformaria o teto por rodada em uma rajada dez vezes maior.
 */
export const agenteInativoMonitor = new BullQueue(
  "AgenteInativoMonitor",
  connection
);

/**
 * Cobrança automática e felicitação de aniversário.
 *
 * Fila própria pelo mesmo motivo da de cima, e com um agravante: cada rodada
 * daqui **manda mensagem para o cliente da loja e gasta dinheiro dela**
 * (conversa iniciada pela empresa na Meta, segmento no SMS). Uma carona num
 * job de minuto em minuto transformaria o teto por rodada numa rajada dez
 * vezes maior — e aqui a rajada é cobrada.
 */
export const cobrancaMonitor = new BullQueue("CobrancaMonitor", connection);

/**
 * O aviso das tarefas: "chegou a hora de ligar para o cliente". Fila própria
 * porque o intervalo é de UM minuto (o lembrete é marcado em hora e minuto) e
 * o `userMonitor`, que já roda nesse ritmo, é o do status de login — misturar
 * os dois faria um erro num derrubar o outro.
 */
export const tarefaMonitor = new BullQueue("TarefaMonitor", connection);

/**
 * Aviso ao cliente quando a O.S. do GestãoClick muda de situação (2026-11-03,
 * Rei do Celular). O GestãoClick não manda webhook: a cada 5 min a rodada
 * consulta as situações que a loja ligou em `osRegras.avisos`. Fila própria
 * porque cada rodada fala com uma API de terceiro com limite de requisições —
 * pendurada num job de minuto em minuto, um GestãoClick lento atrasaria o resto.
 */
export const gestaoClickAvisoMonitor = new BullQueue("GestaoClickAvisoMonitor", connection);

/**
 * Como terminaram as ligações feitas pelo CRM (Digital Vox): o provedor não
 * avisa por webhook, então o relatório dele é consultado de minuto em minuto.
 * Fila própria para uma falha do provedor não derrubar outro job.
 */
export const voipMonitor = new BullQueue("VoipMonitor", connection);

async function handleSendMessage(job) {
  try {
    const { data } = job;

    const whatsapp = await Whatsapp.findByPk(data.whatsappId);

    if (whatsapp == null) {
      throw Error("Whatsapp não identificado");
    }

    const messageData: MessageData = data.data;

    await SendMessage(whatsapp, messageData);
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("MessageQueue -> SendMessage: error", e.message);
    throw e;
  }
}

{/*async function handleVerifyQueue(job) {
  logger.info("Buscando atendimentos perdidos nas filas");
  try {
    const companies = await Company.findAll({
      attributes: ['id', 'name'],
      where: {
        status: true,
        dueDate: {
          [Op.gt]: Sequelize.literal('CURRENT_DATE')
        }
      },
      include: [
        {
          model: Whatsapp, attributes: ["id", "name", "status", "timeSendQueue", "sendIdQueue"], where: {
            timeSendQueue: {
              [Op.gt]: 0
            }
          }
        },
      ]
    }); */}

{/*    companies.map(async c => {
      c.whatsapps.map(async w => {

        if (w.status === "CONNECTED") {

          var companyId = c.id;

          const moveQueue = w.timeSendQueue ? w.timeSendQueue : 0;
          const moveQueueId = w.sendIdQueue;
          const moveQueueTime = moveQueue;
          const idQueue = moveQueueId;
          const timeQueue = moveQueueTime;

          if (moveQueue > 0) {

            if (!isNaN(idQueue) && Number.isInteger(idQueue) && !isNaN(timeQueue) && Number.isInteger(timeQueue)) {

              const tempoPassado = moment().subtract(timeQueue, "minutes").utc().format();
              // const tempoAgora = moment().utc().format();

              const { count, rows: tickets } = await Ticket.findAndCountAll({
                where: {
                  status: "pending",
                  queueId: null,
                  companyId: companyId,
                  whatsappId: w.id,
                  updatedAt: {
                    [Op.lt]: tempoPassado
                  }
                },
                include: [
                  {
                    model: Contact,
                    as: "contact",
                    attributes: ["id", "name", "number", "email", "profilePicUrl"],
                    include: ["extraInfo"]
                  }
                ]
              });

              if (count > 0) {
                tickets.map(async ticket => {
                  await ticket.update({
                    queueId: idQueue
                  });

                  await ticket.reload();

                  const io = getIO();
                  io.to(ticket.status)
                    .to("notification")
                    .to(ticket.id.toString())
                    .emit(`company-${companyId}-ticket`, {
                      action: "update",
                      ticket,
                      ticketId: ticket.id
                    });

                  // io.to("pending").emit(`company-${companyId}-ticket`, {
                  //   action: "update",
                  //   ticket,
                  // });

                  logger.info(`Atendimento Perdido: ${ticket.id} - Empresa: ${companyId}`);
                });
              } else {
                logger.info(`Nenhum atendimento perdido encontrado - Empresa: ${companyId}`);
              }
            } else {
              logger.info(`Condição não respeitada - Empresa: ${companyId}`);
            }
          }
        }
      });
    });
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("SearchForQueue -> VerifyQueue: error", e.message);
    throw e;
  }
}; */}

async function handleCloseTicketsAutomatic() {
  const job = new CronJob('*/1 * * * *', async () => {
    // Em série, e sem relançar: o `map(async)` disparava ~80 consultas de uma
    // vez na virada de cada minuto (o mesmo formato que travou o backend no
    // TransferTicketQueue em 22/10), e o `throw` dentro dele virava rejeição
    // sem dono a cada falha.
    const companies = await Company.findAll({ attributes: ["id"] });
    for (const c of companies) {
      try {
        await ClosedAllOpenTickets(c.id);
      } catch (e: any) {
        Sentry.captureException(e);
        logger.error("ClosedAllOpenTickets -> Verify: error", e.message);
      }
    }
  });
  job.start()
}

async function handleVerifySchedules(job) {
  try {
    const { count, rows: schedules } = await Schedule.findAndCountAll({
      where: {
        status: "PENDENTE",
        sentAt: null,
        sendAt: {
          [Op.gte]: moment().format("YYYY-MM-DD HH:mm:ss"),
          [Op.lte]: moment().add("300", "seconds").format("YYYY-MM-DD HH:mm:ss")
        }
      },
      include: [{ model: Contact, as: "contact" }]
    });
    if (count > 0) {
      schedules.map(async schedule => {
        await schedule.update({
          status: "AGENDADA"
        });
        sendScheduledMessages.add(
          "SendMessage",
          { schedule },
          { delay: atrasoAteOHorario(schedule.sendAt) }
        );
        logger.info(`[🧵] Disparo agendado para: ${schedule.contact.name}`);
      });
    }
  } catch (e: any) {
    Sentry.captureException(e);
    logger.error("SendScheduledMessage -> Verify: error", e.message);
    throw e;
  }
}

async function handleSendScheduledMessage(job) {
  const {
    data: { schedule }
  } = job;
  let scheduleRecord: Schedule | null = null;
  let consultou = false;

  try {
    scheduleRecord = await Schedule.findByPk(schedule.id);
    consultou = true;
  } catch (e) {
    Sentry.captureException(e);
    logger.info(`Erro ao tentar consultar agendamento: ${schedule.id}`);
  }

  // Apagado depois de entrar na fila (nos 5 min antes do horário): pela tela ou
  // pelo cancelamento da API. O job carrega uma CÓPIA do agendamento, então
  // sem esta conferência ele saía mesmo assim. Falha da CONSULTA não conta
  // como apagado: aí envia, como sempre fez.
  if (consultou && !scheduleRecord) {
    logger.info(`[🧵] Agendamento ${schedule.id} apagado antes do envio — não enviado`);
    return;
  }

  const autor = autorDoAgendamento(schedule.userId);

  try {
    let filePath = null;
    if (schedule.mediaPath) {
      filePath = path.resolve("public", schedule.mediaPath);
    }

    if (schedule.templateName) {
      // Agendado por template: sai como template (o único que atravessa a
      // janela de 24h fechada). Usa o registro do banco, não a cópia do job,
      // para valer a última edição.
      await EnviarTemplateAgendadoService(
        (scheduleRecord || schedule) as Schedule,
        autor
      );
    } else if (schedule.ticketId) {
      // Agendado de dentro de uma conversa: envia pelo ticket, o que garante a
      // conexão certa, o canal certo (baileys/official/uazapi/hub) e o registro
      // da mensagem no histórico do atendimento.
      const ticket = await ShowTicketService(
        schedule.ticketId,
        schedule.companyId
      );
      const body = formatBody(schedule.body, ticket.contact);

      if (filePath) {
        const media = {
          originalname: schedule.mediaName || path.basename(filePath),
          filename: path.basename(filePath),
          path: filePath,
          mimetype: (lookup(filePath) || "application/octet-stream") as string
        } as Express.Multer.File;

        await SendWhatsAppMedia({ media, ticket, body, autor });
      } else {
        await SendWhatsAppMessage({ body, ticket, autor });
      }
    } else {
      const whatsapp = await GetDefaultWhatsApp(schedule.companyId);

      await SendMessage(whatsapp, {
        number: schedule.contact.number,
        body: formatBody(schedule.body, schedule.contact),
        mediaPath: filePath
      });
    }

    await scheduleRecord?.update({
      sentAt: moment().format("YYYY-MM-DD HH:mm"),
      status: "ENVIADA"
    });

    logger.info(`[🧵] Mensagem agendada enviada para: ${schedule.contact.name}`);
    sendScheduledMessages.clean(15000, "completed");
  } catch (e: any) {
    Sentry.captureException(e);
    await scheduleRecord?.update({
      status: "ERRO"
    });
    logger.error("SendScheduledMessage -> SendMessage: error", e.message);
    throw e;
  }
}

async function handleVerifyCampaigns(job) {
  /**
   * @todo
   * Implementar filtro de campanhas
   */

  logger.info("[🏁] - Verificando campanhas...");

  /*
   * RESERVA a campanha no mesmo comando que a escolhe.
   *
   * Até 2026-10-19 isto só lia as PROGRAMADAS da próxima HORA e enfileirava,
   * sem mudar nada: como roda a cada 5 s, a mesma campanha entrava de novo a
   * cada passada — e o `delay` ia nos DADOS do job, não nas opções do Bull,
   * então cada cópia começava na hora. A campanha do Clube do Bronze (16/10,
   * 10.780 contatos) foi criada 52 s antes do horário: ~10 cópias do
   * processamento inteiro na fila, uma atrás da outra.
   *
   * Agora o `UPDATE ... WHERE status = 'PROGRAMADA' RETURNING` troca o status
   * para EM_ANDAMENTO e devolve só o que ELE trocou: duas passadas (ou dois
   * backends no deploy start-first) não pegam a mesma campanha. A janela é
   * de 1 minuto à frente, para a tela continuar editável até lá, e 5 minutos
   * para trás, para uma passada perdida (reinício) não perder a campanha.
   */
  const [campaigns]: any = await sequelize.query(
    `update "Campaigns" set status = 'EM_ANDAMENTO', "updatedAt" = now()
      where status = 'PROGRAMADA'
        and "scheduledAt" between now() - interval '5 minutes'
                              and now() + interval '1 minute'
      returning id, "scheduledAt"`
  );

  if (campaigns.length > 0)
    logger.info(`[🚩] - Campanhas encontradas: ${campaigns.length}`);

  for (let campaign of campaigns) {
    try {
      const now = moment();
      const scheduledAt = moment(campaign.scheduledAt);
      const delay = scheduledAt.diff(now, "milliseconds");
      logger.info(
        `[📌] - Campanha enviada para a fila de processamento: Campanha=${campaign.id}, Delay Inicial=${delay}`
      );
      await campaignQueue.add(
        "ProcessCampaign",
        {
          id: campaign.id,
          delay
        },
        {
          delay: Math.max(0, delay),
          // Segunda rede contra duplicata: o Bull ignora um add com o mesmo
          // id enquanto o job anterior existir.
          jobId: `process-campaign-${campaign.id}`,
          removeOnComplete: true
        }
      );
    } catch (err: any) {
      Sentry.captureException(err);
    }
  }

  logger.info("[🏁] - Finalizando verificação de campanhas programadas...");
}

/**
 * A campanha SEM a lista de contatos e SEM os envios — é isto que o preparo e
 * o disparo de cada contato carregam.
 *
 * ## Por que não o `getCampaign` (2026-10-19)
 *
 * O `getCampaign` traz os contatos da lista INTEIRA e todos os envios já
 * criados, cada um com o contato junto. Ele era chamado duas vezes POR
 * CONTATO (preparo e disparo). Medido na produção com a campanha do Clube do
 * Bronze (10.780 contatos): 350–570 ms de CPU por chamada e 974 KB de objeto,
 * crescendo a cada envio criado — custo quadrático, com o processo do Node
 * travado entre uma chamada e outra. Foi isso, somado ao aviso de socket de
 * ~1 MB por contato, que fez o `/health` parar de responder em 16/10 e o
 * Swarm matar o backend dez vezes em dez minutos.
 *
 * Nada do que o preparo e o disparo usam está na lista de contatos: o
 * contato de cada job vem por id, e a finalização conta no banco.
 */
async function carregarCampanhaDoEnvio(id) {
  return await Campaign.findByPk(id, {
    include: [
      { model: ContactList, as: "contactList", attributes: ["id", "name"] },
      { model: Whatsapp, as: "whatsapp", attributes: ["id", "name", "channel"] },
      { model: CampaignChannel, as: "channels" }
    ]
  });
}

/**
 * A campanha foi cancelada (ou apagada) depois de os jobs entrarem na fila?
 *
 * O `CancelService` só tira da fila os disparos que já têm `jobId` gravado —
 * os preparos ainda pendentes ficam lá. Sem esta conferência, cancelar não
 * parava nada: em 16/10 o cancelamento precisou ser feito direto no banco.
 */
const campanhaParou = (campaign: any): boolean =>
  !campaign || campaign.status === "CANCELADA";

/**
 * A campanha COMPLETA, com todos os contatos e envios. NÃO use por contato —
 * ver `carregarCampanhaDoEnvio`. Fica só como referência do filtro de
 * `isWhatsappValid` explicado abaixo.
 */
// eslint-disable-next-line @typescript-eslint/no-unused-vars
async function getCampaign(id) {
  return await Campaign.findByPk(id, {
    include: [
      {
        model: ContactList,
        as: "contactList",
        attributes: ["id", "name"],
        include: [
          {
            model: ContactListItem,
            as: "contacts",
            attributes: ["id", "name", "number", "email", "isWhatsappValid"]
            /*
             * O `where: { isWhatsappValid: true }` saiu daqui.
             *
             * Ele excluia do PUBLICO INTEIRO quem nao tivesse WhatsApp
             * validado — numa campanha de SMS ou de e-mail isso e um filtro
             * de outro canal decidindo quem recebe. Pior: o unico contato da
             * base estava com a coluna `false`, entao qualquer campanha
             * sairia com zero destinatarios sem nada dizendo por que.
             *
             * E a coluna deixou de significar alguma coisa: em canal oficial
             * o `CheckContactNumber` devolve `exists: true` sem perguntar a
             * ninguem (nao ha `onWhatsApp` fora do Baileys, e nao ha uma
             * conexao Baileys nesta operacao). Quem decide se o contato e
             * alcancavel agora e `alcancaContato`, canal a canal.
             */
          }
        ]
      },
      {
        model: Whatsapp,
        as: "whatsapp",
        attributes: ["id", "name"]
      },
      {
        model: CampaignShipping,
        as: "shipping",
        include: [{ model: ContactListItem, as: "contact" }]
      },
      {
        model: CampaignChannel,
        as: "channels"
      }
    ]
  });
}

/**
 * Os canais desta campanha.
 *
 * Campanha gravada antes dos canais (ou por uma integracao que so manda
 * `channel`) cai no formato antigo: um canal so, sem atraso. Assim o caminho
 * de sempre continua funcionando sem uma linha de migracao de dados.
 */
function canaisDaCampanha(campaign): any[] {
  const gravados = campaign?.channels || [];

  if (gravados.length) {
    return [...gravados].sort(
      (a, b) => (a.delayMinutes || 0) - (b.delayMinutes || 0)
    );
  }

  return [
    {
      channel: campaign?.channel || "whatsapp",
      delayMinutes: 0,
      message: null,
      subject: null,
      templateName: null,
      templateLanguage: null
    }
  ];
}

/** A configuracao do canal por onde ESTE envio sai. */
function canalDoEnvio(campaign, canal: string) {
  return (
    canaisDaCampanha(campaign).find(c => c.channel === canal) || {
      channel: canal
    }
  );
}

async function getContact(id) {
  return await ContactListItem.findByPk(id, {
    attributes: ["id", "name", "number", "email"]
  });
}

async function getSettings(campaign) {
  const settings = await CampaignSetting.findAll({
    where: { companyId: campaign.companyId },
    attributes: ["key", "value"]
  });

  let messageInterval: number = 20;
  let longerIntervalAfter: number = 20;
  let greaterInterval: number = 60;
  let variables: any[] = [];

  settings.forEach(setting => {
    if (setting.key === "messageInterval") {
      messageInterval = JSON.parse(setting.value);
    }
    if (setting.key === "longerIntervalAfter") {
      longerIntervalAfter = JSON.parse(setting.value);
    }
    if (setting.key === "greaterInterval") {
      greaterInterval = JSON.parse(setting.value);
    }
    if (setting.key === "variables") {
      variables = JSON.parse(setting.value);
    }
  });

  return {
    messageInterval,
    longerIntervalAfter,
    greaterInterval,
    variables
  };
}

export function parseToMilliseconds(seconds) {
  return seconds * 1000;
}

async function sleep(seconds) {
  logger.info(
    `Sleep de ${seconds} segundos iniciado: ${moment().format("HH:mm:ss")}`
  );
  return new Promise(resolve => {
    setTimeout(() => {
      logger.info(
        `Sleep de ${seconds} segundos finalizado: ${moment().format(
          "HH:mm:ss"
        )}`
      );
      resolve(true);
    }, parseToMilliseconds(seconds));
  });
}

function getCampaignValidMessages(campaign) {
  const messages = [];

  if (!isEmpty(campaign.message1) && !isNil(campaign.message1)) {
    messages.push(campaign.message1);
  }

  if (!isEmpty(campaign.message2) && !isNil(campaign.message2)) {
    messages.push(campaign.message2);
  }

  if (!isEmpty(campaign.message3) && !isNil(campaign.message3)) {
    messages.push(campaign.message3);
  }

  if (!isEmpty(campaign.message4) && !isNil(campaign.message4)) {
    messages.push(campaign.message4);
  }

  if (!isEmpty(campaign.message5) && !isNil(campaign.message5)) {
    messages.push(campaign.message5);
  }

  return messages;
}

function getProcessedMessage(msg: string, variables: any[], contact: any) {
  let finalMessage = msg;

  if (finalMessage.includes("{nome}")) {
    finalMessage = finalMessage.replace(/{nome}/g, contact.name);
  }

  if (finalMessage.includes("{email}")) {
    finalMessage = finalMessage.replace(/{email}/g, contact.email);
  }

  if (finalMessage.includes("{numero}")) {
    finalMessage = finalMessage.replace(/{numero}/g, contact.number);
  }

  variables.forEach(variable => {
    if (finalMessage.includes(`{${variable.key}}`)) {
      const regex = new RegExp(`{${variable.key}}`, "g");
      finalMessage = finalMessage.replace(regex, variable.value);
    }
  });

  return finalMessage;
}

export function randomValue(min, max) {
  return Math.floor(Math.random() * max) + min;
}

async function verifyAndFinalizeCampaign(campaign) {

  /*
   * O ESPERADO e por canal, nao o tamanho da lista.
   *
   * Com tres canais, um contato pode render tres envios — ou um so, se ele
   * tiver telefone e nao tiver e-mail. Comparar com `contacts.length`
   * finalizaria a campanha no meio, assim que o primeiro canal terminasse.
   *
   * CONTADO NO BANCO, com a mesma regra do `alcancaContato` (telefone para
   * WhatsApp/SMS, e-mail para e-mail). Ate 2026-10-19 isto filtrava a lista
   * inteira carregada em memoria, uma vez por contato — ver
   * `carregarCampanhaDoEnvio`. A conta mora no `RelatorioDaCampanhaService`
   * porque o relatório da tela mostra o mesmo número.
   */
  const esperados = await contarEnviosEsperados(campaign);

  /*
   * Fechou quando nao ha mais o que tentar: entregue OU falhado.
   *
   * So o entregue nunca fecharia — bastaria um e-mail invalido numa lista de
   * mil para a campanha ficar EM_ANDAMENTO para sempre, e com tres canais a
   * chance disso triplica.
   */
  const resolvidos = await CampaignShipping.count({
    where: {
      campaignId: campaign.id,
      // Envio órfão (contato apagado da lista) não é um dos esperados:
      // contá-lo finalizaria a campanha antes de o público acabar.
      contactId: { [Op.not]: null },
      [Op.or]: [
        { deliveredAt: { [Op.not]: null } },
        { failedAt: { [Op.not]: null } }
      ]
    }
  });

  const finalizou = esperados > 0 && resolvidos >= esperados;
  if (finalizou && campaign.status !== "FINALIZADA") {
    await campaign.update({ status: "FINALIZADA", completedAt: moment() });
  }

  avisarCampanhaNaTela(campaign, finalizou);
}

/**
 * Último aviso de socket por campanha.
 *
 * Em memória: vale numa réplica só, que é como o backend roda (ver a fila
 * por contato no CLAUDE.md). Numa segunda réplica cada uma teria o seu
 * relógio — o pior caso é o dobro de avisos, não um aviso perdido.
 */
const ultimoAvisoDaCampanha = new Map<number, number>();
const INTERVALO_ENTRE_AVISOS_MS = 3000;

/**
 * Avisa as telas que a campanha andou — no máximo um aviso a cada 3 s, e
 * sempre na mudança de status.
 *
 * O aviso leva a campanha LEVE (sem contatos e sem envios). Até 2026-10-19
 * ele mandava o objeto do `getCampaign` inteiro, ~1 MB com 10 mil contatos,
 * uma vez por contato, para todas as abas abertas da empresa. A tela de
 * listagem só lê nome, status, lista e conexão; o relatório da campanha
 * relê os números pela API ao receber o aviso.
 */
function avisarCampanhaNaTela(campaign: any, forcar = false) {
  try {
    const agora = Date.now();
    const ultimo = ultimoAvisoDaCampanha.get(campaign.id) || 0;
    if (!forcar && agora - ultimo < INTERVALO_ENTRE_AVISOS_MS) return;
    ultimoAvisoDaCampanha.set(campaign.id, agora);
    if (ultimoAvisoDaCampanha.size > 500) ultimoAvisoDaCampanha.clear();

    const record =
      typeof campaign.toJSON === "function" ? campaign.toJSON() : campaign;
    delete record.shipping;
    if (record.contactList) delete record.contactList.contacts;

    const io = getIO();
    io.to(`company-${campaign.companyId}-mainchannel`).emit(
      `company-${campaign.companyId}-campaign`,
      { action: "update", record }
    );
  } catch (err: any) {
    // Script de linha de comando não tem socket; avisar nunca derruba envio.
    logger.warn(`[campanha ${campaign?.id}] aviso de tela falhou: ${err.message}`);
  }
}

async function getCampaignContacts(campaignId: number, batchSize: number = 100, offset: number = 0) {
  // Primeiro, busca a campanha para obter o contactListId
  const campaign = await Campaign.findByPk(campaignId, {
    attributes: ['contactListId']
  });

  if (!campaign || !campaign.contactListId) {
    return [];
  }

  // Busca contatos da lista de contatos com paginação
  // Sem o filtro de `isWhatsappValid` — ver o comentario no `getCampaign`.
  return await ContactListItem.findAll({
    attributes: ['id', 'name', 'number', 'email'],
    where: {
      contactListId: campaign.contactListId
    },
    // Sem ordem, limit+offset no Postgres repete e pula linhas entre paginas.
    order: [["id", "ASC"]],
    limit: batchSize,
    offset: offset
  });
}

async function handleProcessCampaign(job) {
  const startTime = Date.now();
  logger.info("[🏁] - Iniciou o processamento da campanha de ID: " + job.data.id);
  
  try {
    const { id }: ProcessCampaignData = job.data;
    
    // Carrega apenas dados essenciais da campanha
    const campaign = await Campaign.findByPk(id, {
      attributes: ['id', 'name', 'companyId', 'scheduledAt', 'status', 'contactListId', 'audienceSource', 'audienceFilters'],
      include: [{
        model: Whatsapp,
        as: 'whatsapp',
        attributes: ['id', 'name']
      }]
    });

    if (!campaign) {
      logger.error(`[🚨] - Campanha não encontrada: ${id}`);
      return;
    }

    // Cancelada entre a reserva e a hora marcada: nada a montar.
    if (campanhaParou(campaign)) {
      logger.info(`[campanha ${id}] cancelada antes de começar: processamento descartado`);
      return;
    }

    /*
     * RETOMADA, e não recomeço.
     *
     * Este job roda de novo em três situações: o Bull o marcou como travado
     * (o backend morreu no meio, que é o que um deploy faz), o `catch` lá
     * embaixo pediu `retry`, ou alguém apertou "Reiniciar" na tela. Nas três
     * a campanha JÁ TEM envios criados, e tratá-la como nova refaz o público
     * (apagando os itens da lista, o que zera o `contactId` dos envios
     * existentes pela FK SET NULL) e enfileira todo mundo outra vez. Foi
     * assim que 1.350 clientes da Salve meu Cell receberam o template duas
     * vezes em 29/10/2026. Ver `helpers/retomadaDaCampanha`.
     */
    const batchSize = process.env.CAMPAIGN_BATCH_SIZE ? parseInt(process.env.CAMPAIGN_BATCH_SIZE) : 200;
    const enviosJaCriados = await CampaignShipping.count({ where: { campaignId: id } });
    const primeiroEnvioEm = enviosJaCriados
      ? await CampaignShipping.min("createdAt", { where: { campaignId: id } })
      : null;
    const plano = planoDeProcessamento({
      enviosJaCriados,
      primeiroEnvioEm: primeiroEnvioEm as any,
      scheduledAt: campaign.scheduledAt,
      agora: Date.now(),
      tamanhoDoLote: batchSize
    });

    /*
     * Restart manual pelo usuário: recomeça do zero.
     *
     * Na recuperação de crash o offset fica em `enviosJaCriados - lote` para
     * cobrir a janela entre "preparado" e "disparado". No restart manual isso
     * está errado: o CancelService removeu os jobs dos contatos já preparados
     * (posições 0 a offset-1), então eles teriam CampaignShipping sem dispatch
     * e nunca seriam enviados. Com offset 0, PrepareContact re-processa todos
     * os contatos — entregues são ignorados por `deliveredAt`, e os que têm
     * job ativo (nenhum após cancel) são ignorados por `jobAindaVaiRodar`.
     */
    if (plano.retomada && (job.data as any).fromUserRestart) {
      plano.offset = 0;
    }

    if (plano.retomada) {
      logger.warn(
        `[campanha ${id}] RETOMADA${(job.data as any).fromUserRestart ? " (restart manual)" : ""}: ${enviosJaCriados} envios já existem; o público NÃO será refeito e o enfileiramento recomeça da posição ${plano.offset} (tentativa ${job.attemptsMade + 1} do job)`
      );
    }

    /*
     * PÚBLICO VINDO DA BASE REAL: o filtro é resolvido AGORA, e não quando
     * a campanha foi salva.
     *
     * É a diferença entre um público e uma fotografia: salvo na criação,
     * quem virou cliente no intervalo não entraria, e quem foi marcado como
     * 'não perturbe' continuaria dentro — justamente o caso em que o erro
     * custa o número da loja, e não a campanha.
     *
     * O resultado é ESCRITO na lista da campanha, então todo o resto do
     * pipeline (lotes, PrepareContact, CampaignShipping, relatório) segue
     * intacto. Ver `PublicoDaCampanhaService` para o porquê.
     *
     * Numa RETOMADA o público não é tocado: ele já foi resolvido na rodada
     * interrompida, e refazê-lo é o que duplica.
     */
    if (campaign.audienceSource === "contacts" && plano.materializar) {
      try {
        const { contactListId, total } = await materializarPublico(campaign);

        if (!total) {
          logger.warn(
            `[campanha ${id}] o filtro de público não alcançou nenhum contato — nada a disparar`
          );
          // Sem isto ela ficaria EM_ANDAMENTO para sempre: a reserva do
          // `handleVerifyCampaigns` ja trocou o status.
          await campaign.update({ status: "FINALIZADA", completedAt: moment() });
          return;
        }

        // A campanha passa a apontar para a lista materializada: é dela que
        // o `getCampaignContacts` lê os lotes logo abaixo.
        await campaign.update({ contactListId });
      } catch (erro: any) {
        /*
         * Falhar aqui ABORTA a campanha, e não é best-effort como o resto.
         * Seguir com a lista ANTERIOR mandaria o disparo para o público de
         * ontem — que é pior do que não disparar, porque ninguém teria como
         * notar: a campanha diria 'concluída'.
         */
        logger.error(
          `[campanha ${id}] não consegui montar o público, campanha abortada: ${erro?.message}`
        );
        return;
      }
    }

    if (!campaign.contactListId) {
      logger.error(`[🚨] - Campanha ${id} não possui lista de contatos associada`);
      return;
    }

    const settings = await getSettings(campaign);
    /*
     * Enfileirar e barato desde que o preparo deixou de carregar a lista
     * inteira: lotes de 200 com meio segundo de folga poem 10 mil contatos na
     * fila em ~30 s. O ritmo de ENVIO nao depende disto — ele vem do
     * `atrasoDoContato`, pela posicao de cada um.
     */
    const rateLimit = process.env.CAMPAIGN_RATE_LIMIT ? parseInt(process.env.CAMPAIGN_RATE_LIMIT) : 500;
    const ritmo = {
      messageInterval: settings.messageInterval,
      longerIntervalAfter: settings.longerIntervalAfter,
      greaterInterval: settings.greaterInterval
    };
    // A partida e calculada UMA vez; ver `inicioDaCampanha`. Numa retomada
    // ela e a ORIGINAL, senao o ritmo pularia o tempo em que o backend ficou
    // fora — ver `planoDeProcessamento`.
    const inicio = plano.inicio;
    let offset = plano.offset;
    let hasMoreContacts = true;
    let totalProcessed = 0;

    logger.info(`[📊] - Iniciando processamento da campanha ${id} com batchSize: ${batchSize}`);

    while (hasMoreContacts) {
      // Cancelada no meio do enfileiramento (10 mil contatos levam minutos).
      const situacao = await Campaign.findByPk(id, { attributes: ["status"] });
      if (campanhaParou(situacao)) {
        logger.info(`[campanha ${id}] cancelada durante o enfileiramento (offset ${offset})`);
        return;
      }

      const contacts = await getCampaignContacts(id, batchSize, offset);
      
      if (contacts.length === 0) {
        logger.info(`[📊] - Nenhum contato encontrado para a campanha ${id}`);
        hasMoreContacts = false;
        continue;
      }

      logger.info(`[📊] - Processando lote de ${contacts.length} contatos para campanha ${id} (offset: ${offset})`);

      const queuePromises = contacts.map((contact, index) => {
        const posicao = offset + index;
        const sairEm = inicio + deslocamentoDoContato(posicao, ritmo);
        const delay = atrasoDoContato(posicao, inicio, Date.now(), ritmo);

        return campaignQueue.add(
          "PrepareContact",
          {
            contactId: contact.id,
            campaignId: campaign.id,
            variables: settings.variables,
            delay,
            sairEm
          },
          { 
            removeOnComplete: true,
            attempts: 3,
            backoff: {
              type: 'exponential',
              delay: 1000
            }
          }
        );
      });

      await Promise.all(queuePromises);
      totalProcessed += contacts.length;
      offset += contacts.length;

      // Se o número de contatos retornados é menor que o batchSize, significa que chegamos ao fim
      if (contacts.length < batchSize) {
        hasMoreContacts = false;
        logger.info(`[📊] - Último lote processado para campanha ${id}. Total de contatos: ${totalProcessed}`);
      }

      // Log do progresso
      logger.info(`[📊] - Progresso da campanha ${id}:`, {
        processed: totalProcessed,
        currentBatch: contacts.length,
        offset: offset,
        memoryUsage: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + 'MB'
      });

      // Pausa entre batches para não sobrecarregar o sistema
      await new Promise(resolve => setTimeout(resolve, rateLimit));
    }

    await campaign.update({ status: "EM_ANDAMENTO" });
    
    const duration = Date.now() - startTime;
    logger.info(`[✅] - Campanha ${id} processada com sucesso:`, {
      totalContacts: totalProcessed,
      duration: `${Math.round(duration / 1000)}s`,
      memoryUsage: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + 'MB'
    });

  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`[🚨] - Erro ao processar campanha ${job.data.id}:`, {
      error: err.message,
      stack: err.stack,
      memoryUsage: Math.round(process.memoryUsage().heapUsed / 1024 / 1024) + 'MB'
    });

    // Tenta reprocessar o job em caso de erro
    if (job.attemptsMade < 3) {
      logger.info(`[🔄] - Tentativa ${job.attemptsMade + 1} de 3 para campanha ${job.data.id}`);
      await job.retry();
    } else {
      logger.error(`[🚨] - Job falhou após 3 tentativas: ${job.data.id}`);
    }
  }
}

async function handlePrepareContact(job) {
  logger.info("Preparando contatos");
  try {
    const { contactId, campaignId, delay, variables }: PrepareContactData =
      job.data;
    /*
     * O instante ABSOLUTO em que este contato sai. O `delay` relativo foi
     * calculado quando o job entrou na fila; se o preparo rodar atrasado, ele
     * deslocaria o envio. Job antigo (sem `sairEm`) cai no `delay`.
     */
    const sairEm = Number((job.data as any).sairEm);
    const atrasoBase = Number.isFinite(sairEm)
      ? Math.max(0, sairEm - Date.now())
      : Math.max(0, Number(delay) || 0);
    
    logger.info(`[🏁] - Iniciou a preparação do contato | contatoId: ${contactId} CampanhaID: ${campaignId}`);

    const campaign = await carregarCampanhaDoEnvio(campaignId);
    if (!campaign) {
      logger.error(`[🚨] - Campanha ${campaignId} não encontrada`);
      return;
    }
    if (campanhaParou(campaign)) {
      logger.info(`[campanha ${campaignId}] cancelada: preparo do contato ${contactId} descartado`);
      return;
    }

    const contact = await getContact(contactId);
    if (!contact) {
      logger.error(`[🚨] - Contato ${contactId} não encontrado`);
      return;
    }

    /*
     * UM ENVIO POR CANAL.
     *
     * Antes havia uma linha por (campanha, contato) e um `deliveredAt` so.
     * Numa campanha de tres canais o segundo a rodar encontraria a linha do
     * primeiro ja entregue e desistiria em silencio — era essa a guarda que
     * ficava exatamente aqui.
     *
     * Contato que o canal NAO alcanca e pulado, nao registrado: gravar um
     * envio para quem nao tem e-mail encheria o relatorio de falhas que nao
     * sao falhas, e a campanha nunca chegaria a finalizada.
     */
    for (const canal of canaisDaCampanha(campaign)) {
      if (!alcancaContato(canal.channel, contact)) {
        logger.info(
          `[campanha ${campaignId}] contato ${contactId} fora do canal ${canal.channel}: falta o dado de contato`
        );
        continue;
      }

      const campaignShipping: any = {
        number: contact.number,
        contactId,
        campaignId,
        channel: canal.channel,
        /*
         * `CampaignShipping.message` é NOT NULL, e campanha de WhatsApp só com
         * TEMPLATE não tem texto: até 2026-10-19 o `findOrCreate` abaixo
         * falhava em TODO contato e a campanha nunca enviava nada. Foi o que
         * aconteceu com os 10.780 do Clube do Bronze em 16/10 — nenhum envio
         * chegou a ser criado. Achado no teste de carga local. O texto
         * vazio só vale quando o canal e a campanha não têm mensagem.
         */
        message: ""
      };

      /*
       * O texto e do CANAL. So quando ele nao tem um (campanha de um canal
       * so, no formato antigo) vale o sorteio entre as mensagens da
       * campanha, que e o comportamento de sempre.
       */
      const doCanal = (canal.message || "").trim();

      if (doCanal) {
        campaignShipping.message = `‌ ${getProcessedMessage(
          doCanal,
          variables,
          contact
        )}`;
      } else {
        const messages = getCampaignValidMessages(campaign);
        if (messages.length) {
          const radomIndex = randomValue(0, messages.length);
          campaignShipping.message = `‌ ${getProcessedMessage(
            messages[radomIndex],
            variables,
            contact
          )}`;
        }
      }

      /*
       * SEGUNDA REDE: o mesmo NÚMERO nesta campanha e neste canal.
       *
       * A deduplicação abaixo casa por `contactId`, e o `contactId` aponta
       * para o item da lista — que pode ter sido apagado e recriado (público
       * refeito), deixando o envio antigo com `contactId` NULO pela FK
       * `SET NULL`. Sem olhar o número, o contato recriado ganhava um envio
       * novo enquanto o antigo seguia na fila: foi a mensagem em dobro de
       * 29/10/2026 (Salve meu Cell, 1.350 contatos).
       *
       * - Já resolvido pelo número (entregue ou falhado): não manda de novo.
       * - Órfão pendente: é ADOTADO por este contato, em vez de nascer outro.
       */
      if (contact.number && canal.channel !== "email") {
        const mesmosNumeros = await CampaignShipping.findAll({
          where: { campaignId, channel: canal.channel, number: contact.number },
          order: [["id", "ASC"]]
        });

        if (mesmosNumeros.some((s: any) => s.deliveredAt || s.failedAt)) {
          logger.warn(
            `[campanha ${campaignId}] ${contact.number} já teve envio resolvido no canal ${canal.channel}: preparo do contato ${contactId} ignorado`
          );
          continue;
        }

        const doContato = mesmosNumeros.find((s: any) => s.contactId === contactId);
        const orfao = mesmosNumeros.find((s: any) => s.contactId === null);
        if (!doContato && orfao) {
          await orfao.update({ contactId });
          logger.warn(
            `[campanha ${campaignId}] envio órfão ${orfao.id} (${contact.number}) adotado pelo contato ${contactId}`
          );
        }
      }

      const [record, created] = await CampaignShipping.findOrCreate({
        where: { campaignId, contactId, channel: canal.channel },
        defaults: campaignShipping
      });

      if (!created && record.deliveredAt === null) {
        record.set(campaignShipping);
        await record.save();
      }

      /*
       * Preparo repetido (retomada depois de um reinício, ou o órfão adotado
       * acima): o disparo original pode continuar na fila. Enfileirar outro
       * seria a segunda mensagem — o disparo confere `deliveredAt`, mas dois
       * jobs saindo juntos passariam os dois pela conferência.
       */
      if (!created && record.deliveredAt === null && record.jobId) {
        const anterior = await campaignQueue.getJob(record.jobId as any);
        const estado = anterior ? await anterior.getState() : null;
        if (jobAindaVaiRodar(estado)) {
          logger.info(
            `[campanha ${campaignId}] envio ${record.id} já tem disparo ${record.jobId} na fila (${estado}): não enfileira outro`
          );
          continue;
        }
      }

      if (record.deliveredAt === null) {
        /*
         * O atraso do canal SOMA ao da campanha. E por isso que os tres nao
         * saem no mesmo minuto: o `delayMinutes` vira o `delay` do job, e
         * quem segura a mensagem ate a hora e a fila — nao um laco esperando.
         */
        const nextJob = await campaignQueue.add(
          "DispatchCampaign",
          {
            campaignId: campaign.id,
            campaignShippingId: record.id,
            contactListItemId: contactId
          },
          { delay: atrasoBase + atrasoEmMs(canal), removeOnComplete: true }
        );

        await record.update({ jobId: nextJob.id });
      }
    }

    // A finalizacao e conferida no DISPARO, que e quem resolve um envio.
    avisarCampanhaNaTela(campaign);
    logger.info(`[🏁] - Finalizado a preparação do contato | contatoId: ${contactId} CampanhaID: ${campaignId}`);
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`[🚨] - campaignQueue -> PrepareContact -> error: ${err.message}`, {
      contactId: job.data.contactId,
      campaignId: job.data.campaignId,
      error: err.message,
      stack: err.stack
    });
  }
}

/**
 * Dispara UM contato de uma campanha por SMS.
 *
 * Fica separado do caminho do WhatsApp de propósito: os dois não compartilham
 * nada além de "pegar o CampaignShipping". SMS não tem wbot, não tem mídia,
 * não tem lista de arquivos e cobra por segmento.
 *
 * Uma falha aqui NÃO derruba a campanha — cada contato é independente, e um
 * número inválido no meio de uma lista de mil não pode parar os outros. O
 * `SendSmsService` já não lança; o try/catch é para o inesperado.
 */
/**
 * Registra que este envio tentou e nao saiu.
 *
 * NUNCA lanca: e uma anotacao sobre o que ja aconteceu, e um erro ao anotar
 * nao pode derrubar o disparo dos outros contatos da fila.
 */
async function marcarFalha(campaignShipping: any, motivo?: string) {
  try {
    await campaignShipping.update({
      failedAt: moment(),
      failureReason: (motivo || "falha desconhecida").slice(0, 500)
    });
  } catch (err: any) {
    logger.warn(`[campanha] falha ao registrar o motivo: ${err.message}`);
  }
}

/**
 * O e-mail de UM contato de campanha.
 *
 * O assunto e o texto sao do CANAL, e o texto ja veio processado do preparo
 * (as variaveis do contato entram la, uma vez, junto com o do SMS). O
 * assunto e processado aqui porque nao tem onde ser guardado por contato.
 */
async function dispararCampanhaEmail(
  campaignShipping: any,
  campaign: any,
  canal: any
) {
  const email = campaignShipping.contact?.email;

  if (!email) {
    logger.warn(
      `[campanha ${campaign.id}] contato ${campaignShipping.contactId} sem e-mail`
    );
    return;
  }

  try {
    const resultado = await enviarEmailDaCampanha({
      companyId: campaign.companyId,
      email,
      assunto: getProcessedMessage(canal.subject || campaign.name || "", [], campaignShipping.contact),
      texto: (campaignShipping.message || "").trim(),
      campaignId: campaign.id
    });

    if (resultado.ok) {
      await campaignShipping.update({ deliveredAt: moment() });
      logger.info(`[campanha ${campaign.id}] e-mail enviado para ${email}`);
      return;
    }

    // Sem `deliveredAt`: nao entregue e nao entregue. Marcar assim mesmo
    // deixaria a campanha 100% concluida com metade nao enviada.
    await marcarFalha(campaignShipping, resultado.motivo);
    logger.warn(
      `[campanha ${campaign.id}] e-mail NAO enviado para ${email} — ${resultado.motivo}`
    );
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(
      `[campanha ${campaign.id}] erro inesperado no e-mail de ${email} — ${err.message}`
    );
  }
}

/**
 * O WhatsApp de UM contato de campanha, por TEMPLATE.
 *
 * Ver `EnviarPorCanalService` para o porque de cada disparo criar contato e
 * atendimento — e para o porque de NAO assumir o ticket.
 */
async function dispararCampanhaWhatsappOficial(
  campaignShipping: any,
  campaign: any,
  canal: any
) {
  try {
    /*
     * As variáveis `{{n}}` daquele contato.
     *
     * `null` quer dizer que alguma delas ficaria VAZIA — e a Meta recusa a
     * mensagem inteira nesse caso (132000/132012). Pular com um motivo
     * legível é melhor do que somar uma falha que ninguém consegue
     * explicar: o caso comum é o contato salvo só com o número, que são
     * 33% da base.
     */
    const variaveis = resolverVariaveisDaCampanha(
      lerVariaveis(canal.templateVariables),
      {
        name: campaignShipping.contact?.name,
        number: campaignShipping.number
      }
    );

    // Carrossel: as variáveis de cada card, pela mesma régua do corpo.
    const contatoDoEnvio = {
      name: campaignShipping.contact?.name,
      number: campaignShipping.number
    };
    const variaveisDosCards = (lerCardsDoCarrossel(canal.carouselCards) || []).map(card =>
      resolverVariaveisDaCampanha(card.variaveis, contatoDoEnvio)
    );

    if (variaveis === null || variaveisDosCards.some(v => v === null)) {
      await marcarFalha(
        campaignShipping,
        "contato sem nome e sem texto de reserva para a variável"
      );
      return;
    }

    const resultado = await enviarWhatsappDaCampanha({
      companyId: campaign.companyId,
      whatsappId: campaign.whatsappId,
      numero: campaignShipping.number,
      templateName: canal.templateName,
      templateLanguage: canal.templateLanguage,
      variaveis,
      canal,
      variaveisDosCards: variaveisDosCards as any
    });

    if (resultado.ok) {
      await campaignShipping.update({
        deliveredAt: moment(),
        messageId: resultado.messageId || null
      });
      logger.info(
        `[campanha ${campaign.id}] template ${canal.templateName} enviado para ${campaignShipping.number}`
      );
      return;
    }

    await marcarFalha(campaignShipping, resultado.motivo);
    logger.warn(
      `[campanha ${campaign.id}] template NAO enviado para ${campaignShipping.number} — ${resultado.motivo}`
    );
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(
      `[campanha ${campaign.id}] erro inesperado no WhatsApp de ${campaignShipping.number} — ${err.message}`
    );
  }
}

async function dispararCampanhaSms(campaignShippingId: number, campaign: any) {
  const campaignShipping = await CampaignShipping.findByPk(campaignShippingId, {
    include: [{ model: ContactListItem, as: "contact" }]
  });

  if (!campaignShipping) {
    logger.error(`[🚨] - CampaignShipping ${campaignShippingId} não encontrado`);
    return;
  }

  try {
    const resultado = await SendSmsService({
      companyId: campaign.companyId,
      numero: campaignShipping.number,
      texto: campaignShipping.message,
      campaignId: campaign.id
    });

    if (resultado.ok) {
      // `deliveredAt` é o que a tela usa para contar o progresso da campanha.
      await campaignShipping.update({ deliveredAt: moment() });
      logger.info(
        `[sms] campanha ${campaign.id}: ${campaignShipping.number} enviado (${resultado.segmentos} segmento(s))`
      );
    } else {
      // Sem `deliveredAt`: não entregue é não entregue. Marcar assim mesmo
      // deixaria a campanha "100% concluída" com metade não enviada. O que
      // fica registrado é a FALHA, para o contador poder fechar.
      await marcarFalha(
        campaignShipping,
        `${resultado.motivo}${resultado.detalhe ? ` (${resultado.detalhe})` : ""}`
      );
      logger.warn(
        `[sms] campanha ${campaign.id}: ${campaignShipping.number} NÃO enviado — ${resultado.motivo}${
          resultado.detalhe ? ` (${resultado.detalhe})` : ""
        }`
      );
    }
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(
      `[sms] campanha ${campaign.id}: erro inesperado em ${campaignShipping.number} — ${err.message}`
    );
  }
}

async function handleDispatchCampaign(job) {
  try {
    const { data } = job;
    const { campaignShippingId, campaignId }: DispatchCampaignData = data;
    
    logger.info(`[🏁] - Disparando campanha | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);

    const campaign = await carregarCampanhaDoEnvio(campaignId);
    if (!campaign) {
      logger.error(`[🚨] - Campanha ${campaignId} não encontrada`);
      return;
    }
    if (campanhaParou(campaign)) {
      logger.info(`[campanha ${campaignId}] cancelada: envio ${campaignShippingId} descartado`);
      return;
    }

    // Campanha por SMS sai por outro caminho e termina aqui: nada abaixo se
    // aplica. Não há wbot, não há mídia, não há lista de arquivos — e o
    // `GetWhatsappWbot` logo abaixo derrubaria o disparo com "Wbot não
    // encontrado" antes mesmo de chegar no envio.
    const campaignShipping = await CampaignShipping.findByPk(
      campaignShippingId,
      {
        include: [{ model: ContactListItem, as: "contact" }]
      }
    );

    if (!campaignShipping) {
      logger.error(
        `[campanha ${campaignId}] envio ${campaignShippingId} nao encontrado`
      );
      return;
    }

    /*
     * Ja resolvido: um preparo repetido (job reprocessado depois de um
     * reinicio) pode ter enfileirado o mesmo envio duas vezes. Mandar de novo
     * seria a segunda mensagem para o mesmo cliente.
     */
    if (campaignShipping.deliveredAt || campaignShipping.failedAt) {
      logger.info(`[campanha ${campaignId}] envio ${campaignShippingId} ja resolvido: ignorado`);
      return;
    }

    /*
     * TERCEIRA REDE: envio sem contato não sai.
     *
     * `contactId` nulo quer dizer que o item da lista foi apagado depois de o
     * envio ser criado (FK SET NULL) — o público foi refeito, ou a pessoa
     * saiu da lista. No primeiro caso o contato recriado tem (ou adotou) o
     * próprio envio, e mandar este também era a mensagem em dobro de
     * 29/10/2026; no segundo, a pessoa não está mais no público. Nos dois,
     * não mandar é o certo. Fica marcado como falha com o motivo para não
     * voltar à fila e para o relatório explicar.
     */
    if (campaignShipping.contactId === null) {
      logger.warn(
        `[campanha ${campaignId}] envio ${campaignShippingId} (${campaignShipping.number}) sem contato na lista: NÃO enviado`
      );
      await campaignShipping.update({
        failedAt: moment(),
        failureReason: "Contato saiu da lista da campanha (envio órfão): não enviado"
      });
      return;
    }

    /*
     * QUEM DECIDE O CAMINHO E O CANAL DO ENVIO, nao o da campanha.
     *
     * Com varios canais a campanha nao tem mais um canal so — e era
     * `campaign.channel` que esta linha lia. O envio carrega o dele desde o
     * preparo, e e ele que manda.
     */
    const canalDoEnvioAtual = campaignShipping.channel || campaign.channel || "whatsapp";
    const configDoCanal = canalDoEnvio(campaign, canalDoEnvioAtual);

    if (canalDoEnvioAtual === "sms") {
      await dispararCampanhaSms(campaignShippingId, campaign);
      await verifyAndFinalizeCampaign(campaign);
      return;
    }

    if (canalDoEnvioAtual === "email") {
      await dispararCampanhaEmail(campaignShipping, campaign, configDoCanal);
      await verifyAndFinalizeCampaign(campaign);
      return;
    }

    /*
     * WhatsApp em conexao OFICIAL sai por template, e nao pelo wbot.
     *
     * O caminho abaixo e Baileys puro (`GetWhatsappWbot` + `sendMessage`) e
     * nao existe uma conexao Baileys nesta operacao: as 21 sao `official`.
     * Ate aqui a campanha de WhatsApp logava `Wbot nao encontrado` e o
     * `deliveredAt` ficava nulo para sempre — parecia que nada acontecia.
     */
    if (configDoCanal.templateName) {
      await dispararCampanhaWhatsappOficial(
        campaignShipping,
        campaign,
        configDoCanal
      );
      // Sem isto a campanha oficial nunca virava FINALIZADA: so o ramo
      // Baileys, abaixo, conferia — e nao ha conexao Baileys nesta operacao.
      await verifyAndFinalizeCampaign(campaign);
      return;
    }

    /*
     * Sem template e sem uma conexao Baileys nao ha por onde sair. Era aqui que
     * a campanha 14 (03/11/2026, gravada sem canal e sem conexao) quebrava com
     * "Cannot read properties of null (reading 'id')" a cada envio, sem marcar
     * nada: os envios ficavam pendentes e a campanha em EM_ANDAMENTO para
     * sempre. Agora o envio vira FALHA com o motivo, e o relatorio explica.
     */
    if (!campaign.whatsapp || (campaign.whatsapp.channel || "baileys") !== "baileys") {
      const motivo = !campaign.whatsapp
        ? "Campanha sem conexão de WhatsApp: não enviado"
        : "Campanha de WhatsApp sem template aprovado: não enviado (fora da janela de 24h só sai template)";
      logger.warn(`[campanha ${campaignId}] envio ${campaignShippingId}: ${motivo}`);
      await campaignShipping.update({ failedAt: moment(), failureReason: motivo });
      await verifyAndFinalizeCampaign(campaign);
      return;
    }

    const wbot = await GetWhatsappWbot(campaign.whatsapp);

    if (!wbot) {
      logger.error(`[🚨] - Wbot não encontrado para campanha ${campaignId}`);
      return;
    }

    if (!campaign.whatsapp) {
      logger.error(`[🚨] - WhatsApp não encontrado para campanha ${campaignId}`);
      return;
    }

    if (!wbot?.user?.id) {
      logger.error(`[🚨] - Usuário do wbot não encontrado para campanha ${campaignId}`);
      return;
    }

    logger.info(`[🚩] - Disparando campanha | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);


    const chatId = `${campaignShipping.number}@s.whatsapp.net`;

    let body = campaignShipping.message;

    if (!isNil(campaign.fileListId)) {
      logger.info(`[🚩] - Recuperando a lista de arquivos | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);

      try {
        const publicFolder = path.resolve(__dirname, "..", "public");
        const files = await ShowFileService(campaign.fileListId, campaign.companyId)
        const folder = path.resolve(publicFolder, "fileList", String(files.id))
        for (const [index, file] of files.options.entries()) {
          const options = await getMessageOptions(file.path, path.resolve(folder, file.path), file.name);
          await wbot.sendMessage(chatId, { ...options });

          logger.info(`[🚩] - Enviou arquivo: ${file.name} | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);
        };
      } catch (error) {
        logger.error(`[🚨] - Erro ao enviar arquivos: ${error.message}`);
      }
    }

    if (campaign.mediaPath) {
      logger.info(`[🚩] - Preparando mídia da campanha: ${campaign.mediaPath} | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);

      const publicFolder = path.resolve(__dirname, "..", "public");
      const filePath = path.join(publicFolder, campaign.mediaPath);

      const options = await getMessageOptions(campaign.mediaName, filePath, body);
      if (Object.keys(options).length) {
        await wbot.sendMessage(chatId, { ...options });
      }
    }
    else {
      logger.info(`[🚩] - Enviando mensagem de texto da campanha | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);

      await wbot.sendMessage(chatId, {
        text: body
      });
    }

    logger.info(`[🚩] - Atualizando campanha para enviada... | CampaignShippingId: ${campaignShippingId} CampanhaID: ${campaignId}`);

    await campaignShipping.update({ deliveredAt: moment() });

    await verifyAndFinalizeCampaign(campaign);

    logger.info(
      `[🏁] - Campanha enviada para: Campanha=${campaignId};Contato=${campaignShipping.contact.name}`
    );

  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`[🚨] - Erro ao disparar campanha: ${err.message}`, {
      campaignShippingId: job.data.campaignShippingId,
      campaignId: job.data.campaignId,
      error: err.message,
      stack: err.stack
    });
  }
}

async function handleLoginStatus(job) {
  const users: { id: number }[] = await sequelize.query(
    `select id from "Users" where "updatedAt" < now() - '5 minutes'::interval and online = true`,
    { type: QueryTypes.SELECT }
  );
  for (let item of users) {
    try {
      const user = await User.findByPk(item.id);
      await user.update({ online: false });
      logger.info(`Usuário passado para offline: ${item.id}`);
    } catch (e: any) {
      Sentry.captureException(e);
    }
  }
}


async function handleInvoiceCreate() {
  logger.info("Iniciando geração de boletos");
  const job = new CronJob('*/5 * * * * *', async () => {


    const companies = await Company.findAll();
    companies.map(async c => {
      var dueDate = c.dueDate;
      const date = moment(dueDate).format();
      const timestamp = moment().format();
      const hoje = moment(moment()).format("DD/MM/yyyy");
      var vencimento = moment(dueDate).format("DD/MM/yyyy");

      var diff = moment(vencimento, "DD/MM/yyyy").diff(moment(hoje, "DD/MM/yyyy"));
      var dias = moment.duration(diff).asDays();

      if (dias < 20) {
        const plan = await Plan.findByPk(c.planId);

        const sql = `SELECT COUNT(*) mycount FROM "Invoices" WHERE "companyId" = ${c.id} AND "dueDate"::text LIKE '${moment(dueDate).format("yyyy-MM-DD")}%';`
        const invoice = await sequelize.query(sql,
          { type: QueryTypes.SELECT }
        );
        if (invoice[0]['mycount'] > 0) {

        } else {
          const sql = `INSERT INTO "Invoices" (detail, status, value, "updatedAt", "createdAt", "dueDate", "companyId")
          VALUES ('${plan.name}', 'open', '${plan.value}', '${timestamp}', '${timestamp}', '${date}', ${c.id});`

          const invoiceInsert = await sequelize.query(sql,
            { type: QueryTypes.INSERT }
          );

          /*           let transporter = nodemailer.createTransport({
                      service: 'gmail',
                      auth: {
                        user: 'email@gmail.com',
                        pass: 'senha'
                      }
                    });

                    const mailOptions = {
                      from: 'heenriquega@gmail.com', // sender address
                      to: `${c.email}`, // receiver (use array of string for a list)
                      subject: 'Fatura gerada - Sistema', // Subject line
                      html: `Olá ${c.name} esté é um email sobre sua fatura!<br>
          <br>
          Vencimento: ${vencimento}<br>
          Valor: ${plan.value}<br>
          Link: ${process.env.FRONTEND_URL}/financeiro<br>
          <br>
          Qualquer duvida estamos a disposição!
                      `// plain text body
                    };

                    transporter.sendMail(mailOptions, (err, info) => {
                      if (err)
                        console.log(err)
                      else
                        console.log(info);
                    }); */

        }





      }

    });
  });
  job.start()
}

handleCloseTicketsAutomatic()

/*
 * `handleInvoiceCreate()` foi DESLIGADO em 2026-08-17, junto com a
 * aposentadoria do controle de assinatura dentro do CRM (vencimento, plano e
 * recorrência). Ele varria `Company.findAll()` a cada 5 SEGUNDOS e inseria uma
 * fatura para toda empresa a menos de 20 dias do vencimento — cobrança que
 * ninguém mais faz por aqui, e uma consulta à tabela inteira 17 mil vezes por
 * dia para quase sempre não fazer nada.
 *
 * A função continua no arquivo, e as faturas já geradas continuam no banco e
 * na tela do Financeiro: o que acabou foi a geração automática, não o
 * histórico.
 */

/*
 * Presença no agendamento (02/12/2026): aviso 30 min antes e, vencido o
 * horário + tolerância sem presença, o card vai para "Não compareceu". A
 * régua e o teto por rodada moram no serviço. Key NOVA: não há repeatable
 * antigo a remover.
 */
async function handlePresencaNoAgendamento() {
  await VerificarPresencaNoAgendamento();
}

async function handleKanbanIdleAutomations() {
  try {
    await RunIdleAutomationsService();
  } catch (e: any) {
    logger.error(`KanbanAutomationMonitor error: ${e?.message || e}`);
  }
}

/*
 * Devolve para a fila (FixIA) o atendimento parado, despausando o agente de IA
 * naquele contato. A régua e o teto por rodada moram no serviço; aqui só a
 * varredura de empresas.
 *
 * **Em série, e ordenado por id.** Em paralelo, N empresas ligadas
 * disparariam N × 50 webhooks ao mesmo tempo contra os agentes — e a ordem
 * estável é o que torna o log de uma rodada comparável com o da anterior,
 * mesma razão do `handleSincronizarCatalogos`.
 */
async function handleDespausarAgenteInativo() {
  try {
    const empresas = await Company.findAll({
      attributes: ["id"],
      order: [["id", "ASC"]]
    });

    for (const empresa of empresas) {
      try {
        await DespausarAgenteInativoService(empresa.id);
      } catch (e: any) {
        // Uma empresa que falha não pode impedir as outras: o erro é dela.
        logger.error(
          `AgenteInativoMonitor: empresa ${empresa.id} falhou: ${e?.message || e}`
        );
      }
    }
  } catch (e: any) {
    logger.error(`AgenteInativoMonitor error: ${e?.message || e}`);
  }
}

async function handleVerificarLigacoes() {
  try {
    await VerificarLigacoesService();
  } catch (e: any) {
    logger.error(`VoipMonitor error: ${e?.message || e}`);
  }
}

async function handleAvisarSituacaoGestaoClick() {
  try {
    await AvisarSituacaoDaOsGestaoClickService();
  } catch (e: any) {
    logger.error(`GestaoClickAvisoMonitor error: ${e?.message || e}`);
  }
}

async function handleReacenderNaoLida() {
  // Nunca lança: o serviço engole o próprio erro.
  await ReacenderNaoLidaService();
}

async function handleAvisarTarefas() {
  try {
    await AvisarTarefasVencendoService();
  } catch (e: any) {
    logger.error(`TarefaMonitor error: ${e?.message || e}`);
  }
}

async function handleInstagramTokenRefresh() {
  try {
    await RenovarTokensInstagramService();
    await VerificarTokensInstagramService();
  } catch (e: any) {
    logger.error(`InstagramTokenMonitor error: ${e?.message || e}`);
  }
}

/**
 * A régua de cobrança.
 *
 * O serviço já percorre as empresas em série, pula as que estão com a régua
 * desligada e respeita o teto por rodada — este `handle` é só a casca, e é por
 * isso que ele não repete o laço aqui. Ele nunca deixa a exceção subir: a
 * fila do Bull re-tentaria o job, e re-tentar cobrança é mandar a mesma
 * mensagem duas vezes.
 */
async function handleReguaDeCobranca() {
  try {
    await ExecutarReguaDeTodasAsEmpresas();
  } catch (e: any) {
    logger.error(`CobrancaMonitor error: ${e?.message || e}`);
  }
}

/**
 * A felicitação de aniversário.
 *
 * Roda de HORA em hora, e não uma vez por dia, porque cada empresa escolhe a
 * própria hora de envio — o serviço compara a hora local da loja (UTC-3) com a
 * configurada e não faz nada nas outras 23 rodadas. É o que permite cada loja
 * ter um horário sem um job por empresa.
 */
async function handleAniversarios() {
  try {
    await EnviarAniversariosDeTodasAsEmpresas();
  } catch (e: any) {
    logger.error(`AniversarioMonitor error: ${e?.message || e}`);
  }
}

/**
 * Follow-up pós-venda: a mensagem N dias após a O.S. ser finalizada.
 *
 * Uma vez por dia (10:00 BR). O serviço vê quais empresas ligaram a opção e,
 * em cada uma, as O.S. finalizadas no dia civil `hoje - dias` que ainda não
 * foram avisadas. Nunca lança por empresa nem por O.S.
 */
async function handleFollowupOs() {
  try {
    await EnviarFollowupDaOsService();
  } catch (e: any) {
    logger.error(`FollowupOsMonitor error: ${e?.message || e}`);
  }
}

/**
 * Régua de lembretes da O.S. (orçamento sem resposta, pronto sem retirada,
 * abandono). Uma vez por dia, 10:30 BR; o serviço só age em dia útil e só nas
 * empresas que ligaram alguma regra. Nunca lança por empresa nem por O.S.
 */
async function handleLembretesOs() {
  try {
    await EnviarLembretesDaOsService();
  } catch (e: any) {
    logger.error(`LembretesOsMonitor error: ${e?.message || e}`);
  }
}

/*
 * Quem sincroniza cada origem. A tabela é a fonte única: acrescentar uma
 * origem nova é uma linha aqui, e origem SEM sincronizador simplesmente não
 * entra no laço.
 *
 * Até 2026-08-28 o job chamava o `SincronizarComMlcService` para TODA
 * integração ativa, fosse ela qual fosse. Duas consequências, as duas medidas
 * no log das 02:00 daquele dia: a empresa 28 (Nex) **nunca era sincronizada**
 * — exatamente a dor que o job veio resolver — e cada linha que não fosse
 * Minha Loja Conectada virava uma de erro ("Conecte o Minha Loja Conectada
 * antes de sincronizar"), com a empresa 28 aparecendo duas vezes porque tinha
 * duas linhas ativas.
 */
const SINCRONIZAR_POR_ORIGEM: Record<
  string,
  (req: { companyId: number }) => Promise<ResumoDaSincronizacao>
> = {
  [PROVIDER_MLC]: SincronizarComMlcService,
  [PROVIDER_NEX]: SincronizarComNexService,
  [PROVIDER_SMARTPOS]: SincronizarComSmartposService,
  [PROVIDER_GESTAOCLICK]: SincronizarComGestaoClickService,
  [PROVIDER_VIRABC]: SincronizarComVirabcService
};

async function handleSincronizarCatalogos() {
  const integracoes = await StockIntegration.findAll({
    where: { active: true }
  });

  // Quem decide é o `planejarSincronizacao`, testado à parte: uma rodada por
  // EMPRESA, com o serviço da origem dela. Ver o helper para o porquê.
  const { sincronizar, ambiguas } = planejarSincronizacao(integracoes);

  for (const { companyId, providers } of ambiguas) {
    logger.warn(
      `[CatalogoSync] empresa ${companyId} tem mais de uma origem ativa ` +
        `(${providers.join(", ")}) — nenhuma foi sincronizada. ` +
        "Desative a que não manda no saldo."
    );
  }

  for (const integracao of sincronizar) {
    const { companyId, provider } = integracao;

    // Falha numa empresa não pode pular as outras: cada uma tem a sua origem,
    // e o `lastError` da que falhou já fica gravado pelo próprio serviço.
    try {
      // Em série, pela mesma razão do handleOutrasUnidades abaixo.
      // eslint-disable-next-line no-await-in-loop
      const resumo = await SINCRONIZAR_POR_ORIGEM[provider]({ companyId });
      logger.info(
        `[CatalogoSync] empresa ${companyId} (${provider}): ${resumo.criados} criados, ${resumo.atualizados} atualizados, ${resumo.saldoAjustado} saldos`
      );
    } catch (e: any) {
      logger.error(
        `[CatalogoSync] empresa ${companyId} (${provider}): ${e?.message || e}`
      );
    }
  }
}

async function handleOutrasUnidades() {
  try {
    const integracoes = await StockIntegration.findAll({ where: { active: true } });

    for (const integracao of integracoes) {
      // Em serie: o teto de 60 chamadas/min e por token, mas duas empresas
      // preenchendo ao mesmo tempo competiriam pela CPU e pela rede desta VPS
      // sem chegar mais rapido em nenhuma das duas.
      // eslint-disable-next-line no-await-in-loop
      await PreencherOutrasUnidadesService({ companyId: integracao.companyId });
    }
  } catch (e: any) {
    logger.error(`OutrasUnidadesMonitor error: ${e?.message || e}`);
  }
}

/**
 * Um passo do funil de mensagens.
 *
 * O servico nao lanca — as guardas (card saiu da coluna, cliente respondeu,
 * janela de 24h fechada) e os erros de envio ja viram log e linha de execucao
 * la dentro. Este `try` e para o inesperado, e para o job nao ficar preso em
 * retentativa.
 */
async function handlePassoDoFunil(job) {
  try {
    await DispararPassoDoFunilService(job.data);
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`[funil] erro inesperado na fila: ${err.message}`);
  }
}

// "Execução recorrente": a cada passada, as automações cuja hora chegou rodam
// nos cards que estão na coluna. A janela de "é agora" é o intervalo da
// passada (ver `recorrencia.estaNaHora`): mudar o cron sem mudar a constante
// faria horários caírem em duas passadas, ou em nenhuma.
// "Cliente sem resposta da equipe" (2026-10-30): de minuto em minuto, porque o
// prazo é curto (a IBTECH devolve ao agente em 10 min). O serviço não lança.
async function handleKanbanClientWaitingAutomations() {
  try {
    await RunClientWaitingAutomationsService();
  } catch (e: any) {
    logger.error(`KanbanAutomationMonitor (cliente esperando) error: ${e?.message || e}`);
  }
  // Cliente na aba Suporte sem resposta da equipe (2026-11-28): aviso do sistema, todas as empresas.
  try {
    await AvisarSuporteEsperandoService();
  } catch (e: any) {
    logger.error(`Aviso de Suporte esperando error: ${e?.message || e}`);
  }
}

async function handleKanbanRecurringAutomations() {
  try {
    await RunRecurringAutomationsService();
  } catch (e: any) {
    logger.error(`KanbanAutomationMonitor (recorrente) error: ${e?.message || e}`);
  }
}

// Lembrete diário de "atualize o Kanban": um popup central no horário que cada
// empresa configurou. Mesma janela de 5 min da recorrência.
async function handleLembreteKanban() {
  try {
    await AvisarLembreteKanbanService();
  } catch (e: any) {
    logger.error(`KanbanAutomationMonitor (lembrete) error: ${e?.message || e}`);
  }
}

// Automação de coluna adiada para o expediente ("Respeitar horário de
// expediente" no builder). O serviço não lança; isto é a rede de segurança.
async function handleAutomacaoAdiada(job) {
  try {
    await ExecutarAutomacaoAdiadaService(job.data);
  } catch (err: any) {
    Sentry.captureException(err);
    logger.error(`[KanbanAutomation] erro inesperado na fila de adiadas: ${err.message}`);
  }
}

export async function startQueueProcess() {

  logger.info("[🏁] - Iniciando processamento de filas");

  messageQueue.process("SendMessage", handleSendMessage);

  scheduleMonitor.process("Verify", handleVerifySchedules);

  sendScheduledMessages.process("SendMessage", handleSendScheduledMessage);

  userMonitor.process("VerifyLoginStatus", handleLoginStatus);


  kanbanAutomationMonitor.process("VerifyIdle", handleKanbanIdleAutomations);

  kanbanAutomationMonitor.process("VerifyRecurring", handleKanbanRecurringAutomations);
  kanbanAutomationMonitor.process("VerifyClientWaiting", handleKanbanClientWaitingAutomations);
  kanbanAutomationMonitor.process("VerifyKanbanReminder", handleLembreteKanban);
  kanbanAutomationMonitor.process("VerifyPresenca", handlePresencaNoAgendamento);

  instagramTokenMonitor.process("RefreshTokens", handleInstagramTokenRefresh);

  agenteInativoMonitor.process("Despausar", handleDespausarAgenteInativo);

  tarefaMonitor.process("Avisar", handleAvisarTarefas);
  tarefaMonitor.process("ReacenderNaoLida", handleReacenderNaoLida);
  gestaoClickAvisoMonitor.process("Avisar", handleAvisarSituacaoGestaoClick);
  voipMonitor.process("Verificar", handleVerificarLigacoes);

  /*
   * Os passos do funil de mensagens disparado por coluna do Kanban.
   *
   * A fila e declarada em `libs/funilQueue` para nao fechar ciclo de import:
   * este arquivo importa o servico que agenda, e o servico precisa da fila.
   * Aqui so se registra o consumidor.
   */
  funilQueue.process("PassoDoFunil", handlePassoDoFunil);

  automacaoAdiadaQueue.process(JOB_ADIADO, handleAutomacaoAdiada);
  // Pesquisa da coluna com "enviar N dias depois" (2026-12-02). O serviço não lança.
  automacaoAdiadaQueue.process(JOB_PESQUISA_AGENDADA, (job) => EnviarPesquisaAgendadaService(job.data));
  // "Funil concluído sem resposta": a conferência roda 4h depois do último passo.
  automacaoAdiadaQueue.process(JOB_FUNIL_CONCLUIDO, (job) => conferirFunilConcluido(job.data));

  cobrancaMonitor.process("ReguaDeCobranca", handleReguaDeCobranca);

  cobrancaMonitor.process("Aniversarios", handleAniversarios);

  cobrancaMonitor.process("FollowupOs", handleFollowupOs);
  cobrancaMonitor.process("LembretesOs", handleLembretesOs);

  outrasUnidadesMonitor.process("Preencher", handleOutrasUnidades);

  outrasUnidadesMonitor.process("SincronizarCatalogos", handleSincronizarCatalogos);

  campaignQueue.process("VerifyCampaigns", 1, handleVerifyCampaigns);

  campaignQueue.process("ProcessCampaign", 1, handleProcessCampaign);

  campaignQueue.process("PrepareContact", 1, handlePrepareContact);

  campaignQueue.process("DispatchCampaign", 1, handleDispatchCampaign);


  //queueMonitor.process("VerifyQueueStatus", handleVerifyQueue);

  async function cleanupCampaignQueue() {
    try {
      await campaignQueue.clean(12 * 3600 * 1000, 'completed');
      await campaignQueue.clean(24 * 3600 * 1000, 'failed');

      const jobs = await campaignQueue.getJobs(['waiting', 'active']);
      for (const job of jobs) {
        if (Date.now() - job.timestamp > 24 * 3600 * 1000) {
          await job.remove();
        }
      }
    } catch (error) {
      logger.error('[🚨] - Erro na limpeza da fila de campanhas:', error);
    }
  }
  setInterval(cleanupCampaignQueue, 6 * 3600 * 1000);

  setInterval(async () => {
    const jobCounts = await campaignQueue.getJobCounts();
    const memoryUsage = process.memoryUsage();

    logger.info('[📌] - Status da fila de campanhas:', {
      jobs: jobCounts,
      memory: {
        heapUsed: Math.round(memoryUsage.heapUsed / 1024 / 1024) + 'MB',
        heapTotal: Math.round(memoryUsage.heapTotal / 1024 / 1024) + 'MB'
      }
    });
  }, 5 * 60 * 1000);

  campaignQueue.on('completed', (job) => {
    logger.info(`[📌] -   Campanha ${job.id} completada em ${Date.now() - job.timestamp}ms`);
  });

  scheduleMonitor.add(
    "Verify",
    {},
    {
      repeat: { cron: "*/5 * * * * *", key: "verify" },
      removeOnComplete: true
    }
  );

  campaignQueue.add(
    "VerifyCampaigns",
    {},
    {
      repeat: { cron: "*/20 * * * * *", key: "verify-campaing" },
      removeOnComplete: true
    }
  );

  userMonitor.add(
    "VerifyLoginStatus",
    {},
    {
      repeat: { cron: "* * * * *", key: "verify-login" },
      removeOnComplete: true
    }
  );

  /*
   * Automações por TEMPO ("card parado X na coluna", "sem interação há X").
   *
   * Passou de 30 para 5 minutos em 2026-09-25, quando o gatilho deixou de ser
   * medido em dias: com meia hora entre passadas, um alerta de "15 minutos em
   * Orçamento" chegaria com até 30 min de atraso — e aí ele não é alerta, é
   * relatório. É também por isso que `PRAZO_MINIMO_MIN` são 5 minutos: abaixo
   * disso o job não tem como ser pontual.
   *
   * A passada ficou barata na mesma mudança: a consulta filtra a janela no
   * BANCO e quase sempre devolve zero linhas, em vez de trazer os 15.090
   * cards em coluna para dentro do Node a cada rodada.
   */
  kanbanAutomationMonitor.add(
    "VerifyPresenca",
    {},
    {
      repeat: { cron: "*/5 * * * *", key: "verify-presenca-agendamento" },
      removeOnComplete: true
    }
  );

  kanbanAutomationMonitor.add(
    "VerifyIdle",
    {},
    {
      repeat: { cron: "*/5 * * * *", key: "verify-kanban-idle" },
      removeOnComplete: true
    }
  );

  // "Execução recorrente" (dias da semana + horário): a cada 5 minutos, que é
  // a janela que `estaNaHora` confere. O cron e a constante andam juntos.
  kanbanAutomationMonitor.add(
    "VerifyRecurring",
    {},
    {
      repeat: {
        cron: `*/${INTERVALO_DO_MONITOR_MIN} * * * *`,
        key: "verify-kanban-recurring"
      },
      removeOnComplete: true
    }
  );

  kanbanAutomationMonitor.add(
    "VerifyClientWaiting",
    {},
    {
      repeat: { cron: "* * * * *", key: "verify-kanban-client-waiting" },
      removeOnComplete: true
    }
  );

  // Lembrete diário de "atualize o Kanban": a cada 5 minutos, a mesma janela
  // que `estaNaHora` confere. O cron e a constante andam juntos.
  kanbanAutomationMonitor.add(
    "VerifyKanbanReminder",
    {},
    {
      repeat: {
        cron: `*/${INTERVALO_DO_MONITOR_MIN} * * * *`,
        key: "verify-kanban-reminder"
      },
      removeOnComplete: true
    }
  );

  // Tokens do Instagram: uma vez por dia, de madrugada. A margem de renovação
  // é de 10 dias (ver DIAS_PARA_RENOVAR), então uma passada diária dá dez
  // chances antes de vencer — e token vencido NÃO se renova, só reconectando.
  instagramTokenMonitor.add(
    "RefreshTokens",
    {},
    {
      repeat: { cron: "0 4 * * *", key: "refresh-instagram-tokens" },
      removeOnComplete: true
    }
  );

  /*
   * Despausar o agente: de 10 em 10 minutos.
   *
   * O prazo que interessa é de HORAS, então o intervalo não precisa ser curto
   * — ele só decide o atraso máximo entre o atendimento esfriar e voltar para
   * a fila. E é o que faz o teto de 50 por rodada drenar o passivo (409 na
   * maior empresa, medido em 2026-08-28) em pouco mais de uma hora, sem
   * rajada contra o agente de IA.
   */
  agenteInativoMonitor.add(
    "Despausar",
    {},
    {
      repeat: { cron: "*/2 * * * *", key: "despausar-agente-inativo" },
      removeOnComplete: true
    }
  );

  /*
   * O aviso das tarefas, de minuto em minuto: o lembrete é marcado em hora e
   * minuto, e um atraso de até 60 s é o que a pessoa espera de "às 14h".
   * Cada rodada só lê o que tem `notifyAt` vencido e ainda não avisado — com
   * índice parcial, custa nada quando não há tarefa.
   */
  /*
   * Ligações pelo CRM: de minuto em minuto. Sem ligação em curso, a rodada é
   * uma consulta vazia ao banco e nada vai ao provedor.
   */
  voipMonitor.add(
    "Verificar",
    {},
    {
      repeat: { cron: "* * * * *", key: "verificar-ligacoes" },
      removeOnComplete: true
    }
  );

  tarefaMonitor.add(
    "Avisar",
    {},
    {
      repeat: { cron: "* * * * *", key: "avisar-tarefas" },
      removeOnComplete: true
    }
  );

  // "Visualizou e não respondeu": o badge de não lida volta depois do prazo.
  tarefaMonitor.add(
    "ReacenderNaoLida",
    {},
    {
      repeat: { cron: "* * * * *", key: "reacender-nao-lida" },
      removeOnComplete: true
    }
  );

  // De 5 em 5 min, no minuto 2 (fora da virada em que os outros crons se juntam).
  gestaoClickAvisoMonitor.add(
    "Avisar",
    {},
    {
      repeat: { cron: "2-59/5 * * * *", key: "avisar-situacao-gestaoclick" },
      removeOnComplete: true
    }
  );

  /*
   * A régua de cobrança: de 30 em 30 minutos.
   *
   * O prazo que interessa é de DIAS, então o intervalo não precisa ser curto —
   * ele só decide o atraso máximo entre a etapa vencer e a cobrança sair. E é
   * o que faz o teto por rodada drenar um passivo grande ao longo do dia sem
   * rajada contra a Meta.
   *
   * **Não é de minuto em minuto de propósito**: cada rodada custa dinheiro da
   * loja, e um intervalo curto multiplicaria o estrago de uma régua mal
   * configurada antes de alguém conseguir desligá-la.
   */
  cobrancaMonitor.add(
    "ReguaDeCobranca",
    {},
    {
      repeat: { cron: "*/30 * * * *", key: "regua-de-cobranca" },
      removeOnComplete: true
    }
  );

  /*
   * Aniversários: de hora em hora, no minuto 5.
   *
   * De hora em hora porque cada empresa escolhe a própria hora de envio; o
   * serviço compara com a hora local da loja (UTC-3) e não faz nada nas outras
   * 23 rodadas.
   *
   * No minuto 5, e não no zero: a hora cheia é onde todo cron se acumula, e
   * este dispara mensagem para cliente — não vale disputar E/S com o resto.
   */
  cobrancaMonitor.add(
    "Aniversarios",
    {},
    {
      repeat: { cron: "5 * * * *", key: "aniversarios" },
      removeOnComplete: true
    }
  );

  // Follow-up pós-venda da O.S.: uma vez por dia, 10:00 BR (o container roda em
  // America/Sao_Paulo). Horário comercial, depois do movimento abrir.
  cobrancaMonitor.add(
    "FollowupOs",
    {},
    {
      repeat: { cron: "0 10 * * *", key: "followup-os-posvenda" },
      removeOnComplete: true
    }
  );

  // Régua de lembretes da O.S.: 10:30 BR, meia hora depois do pós-venda para
  // as duas rodadas não disputarem o envio. O serviço pula sábado e domingo.
  cobrancaMonitor.add(
    "LembretesOs",
    {},
    {
      repeat: { cron: "30 10 * * *", key: "lembretes-os" },
      removeOnComplete: true
    }
  );

  // Catálogo inteiro (criados + preços + nomes se a flag deixar + saldos) de
  // toda empresa integrada: às 2h (varredura completa, ANTES do preenchimento
  // das 3h, pra o job das outras unidades rodar em cima do catálogo do dia) E
  // a cada 2h das 8h às 20h. Antes disto a sincronização automática era só às
  // 2h, e peça que chegava de manhã — a bateria recém-reposta que estava em
  // falta — só aparecia para a IA na madrugada seguinte, respondida como "sem
  // estoque" o dia todo. A varredura é barata (MLC/SmartPOS/GestãoClick são
  // HTTP; o Nex abre um Chromium, ~30s), e o saldo entra como AJUSTE: rodada
  // que não muda nada não vira linha no razão, então repetir não polui o
  // extrato.
  //
  // O 03:00–05:30 fica de fora de propósito: é a janela do "Preencher" (outras
  // unidades), que divide o MESMO token do Minha Loja Conectada e leva ~2h30 na
  // Tupã. A primeira rodada do dia é às 8h, com folga do fim daquele job.
  //
  // ATENÇÃO ao mexer neste cron: o Bull identifica o repeatable pelo cron, não
  // pela key. Trocar o cron NÃO apaga o antigo do Redis — os dois disparam.
  // Depois do deploy, remova o repeatable antigo com o cron ANTERIOR
  // (ver a seção "Mudar o cron NÃO substitui o job repetível do Bull").
  outrasUnidadesMonitor.add(
    "SincronizarCatalogos",
    {},
    {
      repeat: { cron: "0 2,8,10,12,14,16,18,20 * * *", key: "sincronizar-catalogos" },
      removeOnComplete: true
    }
  );

  // 3h da manha: ~2h30 de trabalho lento, terminando antes do movimento do dia.
  outrasUnidadesMonitor.add(
    "Preencher",
    {},
    {
      repeat: { cron: "0 3 * * *", key: "preencher-outras-unidades" },
      removeOnComplete: true
    }
  );

  queueMonitor.add(
    "VerifyQueueStatus",
    {},
    {
      repeat: { cron: "*/20 * * * * *" },
      removeOnComplete: true
    }
  );
}
