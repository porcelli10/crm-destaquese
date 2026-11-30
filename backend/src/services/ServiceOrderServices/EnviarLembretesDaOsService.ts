import { Op } from "sequelize";
import * as Sentry from "@sentry/node";

import ServiceOrder from "../../models/ServiceOrder";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Setting from "../../models/Setting";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { montarComponentes } from "../../helpers/variaveisDeTemplate";
import { logger } from "../../utils/logger";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import CriarTarefaService from "../TaskServices/CriarTarefaService";
import ResolverDestinoDaOsService, { abrirAtendimentoParaOs } from "./ResolverDestinoDaOsService";
import { renderNotificationMessage } from "./serviceOrderNotifications";
import { variaveisDoTemplate } from "./serviceOrderTemplate";
import { emitServiceOrder, formatServiceOrderNumber, reloadServiceOrder } from "./helpers";
import User from "../../models/User";
import {
  AlertaDaEquipe,
  LEMBRETES_OS_KEY,
  LembretesConfig,
  TemplateDoLembrete,
  alertasDaEquipe,
  algumaRegraLigada,
  decidirLembrete,
  ehDiaUtil,
  parseLembretesConfig,
  proximoDiaUtil
} from "./lembretesDaOs";
import { STATUS_QUE_ENCERRAM } from "./serviceOrderStatus";

// Teto por empresa e por rodada: ligar a régua não pode virar enxurrada de
// conversas iniciadas (cada template é cobrado). Mesma régua do follow-up.
const MAX_POR_RODADA = 50;

/*
 * Quem conversou com o cliente nas últimas 48 h não recebe lembrete hoje: ou o
 * assunto está andando (atendente, agente), ou o funil do Kanban ("Follow-up de
 * orçamento") acabou de mandar o dele. Não conta a casa — tenta de novo amanhã.
 */
const CONVERSA_RECENTE_MS = 48 * 60 * 60 * 1000;

/**
 * A régua de lembretes da O.S. (job diário; regras em `lembretesDaOs`).
 *
 * Só em dia útil (seg–sex): os alertas ao cliente "só saem em dia útil; se a
 * data cair no fim de semana, sai na segunda" — e como a contagem é por casas
 * vencidas, a casa do sábado sai naturalmente na segunda.
 *
 * Best-effort: uma O.S. que falha não derruba as outras, uma empresa não
 * derruba as demais.
 */
const EnviarLembretesDaOsService = async (agora: number = Date.now()): Promise<void> => {
  if (!ehDiaUtil(agora)) return;

  const settings = await Setting.findAll({ where: { key: LEMBRETES_OS_KEY } });
  const empresas = settings
    .map(s => ({ companyId: s.companyId, config: parseLembretesConfig(s.value) }))
    .filter(e => algumaRegraLigada(e.config) && e.config.ativadoEm)
    .sort((a, b) => a.companyId - b.companyId);

  for (const { companyId, config } of empresas) {
    try {
      // eslint-disable-next-line no-await-in-loop
      await daEmpresa(companyId, config, agora);
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(`[O.S. lembretes] falha na empresa ${companyId}: ${err?.message || err}`);
    }
    try {
      // eslint-disable-next-line no-await-in-loop
      await alertasDaEmpresa(companyId, config, agora);
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(`[O.S. alertas] falha na empresa ${companyId}: ${err?.message || err}`);
    }
  }
};

/*
 * Quem "assina" a tarefa criada pelo sistema: o técnico, quem abriu a O.S. ou,
 * na falta dos dois, o primeiro admin da empresa (a tarefa exige um autor).
 */
const autorDaTarefa = async (companyId: number, os: ServiceOrder): Promise<number | null> => {
  if (os.technicianId) return os.technicianId;
  if (os.userId) return os.userId;
  const admin = await User.findOne({ where: { companyId, profile: "admin" }, attributes: ["id"], order: [["id", "ASC"]] });
  return admin?.id || null;
};

const tarefaPara = async (
  companyId: number,
  os: ServiceOrder,
  title: string,
  description: string
): Promise<boolean> => {
  const autor = await autorDaTarefa(companyId, os);
  if (!autor) return false;
  // Prazo em 2 min e lembrete 0: o aviso ao vivo sai na rodada seguinte do
  // job de tarefas, para o técnico (ou para todos, quando a O.S. não tem um).
  await CriarTarefaService({
    companyId,
    actorId: autor,
    userId: os.technicianId || null,
    contactId: os.contactId || null,
    title,
    description,
    dueAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    remindMinutesBefore: 0
  });
  return true;
};

/**
 * Alertas para a EQUIPE (não ao cliente): véspera do prazo e orçamento
 * atrasado. Viram tarefa. Regras puras em `alertasDaEquipe`.
 */
const alertasDaEmpresa = async (companyId: number, config: LembretesConfig, agora: number): Promise<void> => {
  const { equipe } = config;
  if (!equipe.alertaVespera && !equipe.alertaOrcamentoAtrasado) return;

  const ou: any[] = [];
  if (equipe.alertaVespera) {
    const amanha = proximoDiaUtil(agora);
    ou.push({
      status: { [Op.notIn]: STATUS_QUE_ENCERRAM },
      deliveryForecast: {
        [Op.gte]: new Date(`${amanha}T00:00:00.000Z`),
        [Op.lt]: new Date(new Date(`${amanha}T00:00:00.000Z`).getTime() + 24 * 60 * 60 * 1000)
      }
    });
  }
  if (equipe.alertaOrcamentoAtrasado) {
    ou.push({
      status: { [Op.in]: ["aberto", "avaliacao"] },
      alertaOrcamentoEm: null,
      createdAt: { [Op.gte]: new Date(config.ativadoEm as string) }
    });
  }

  const where: any = { companyId, [Op.or]: ou };
  const ordens = await ServiceOrder.findAll({ where, order: [["number", "ASC"]], limit: 200 });

  for (const os of ordens) {
    const alertas: AlertaDaEquipe[] = alertasDaEquipe(os, config, agora);
    const numero = formatServiceOrderNumber(os.number);
    const equipamento = [os.equipmentType, os.brand, os.model].filter(Boolean).join(" ") || "equipamento";
    for (const alerta of alertas) {
      try {
        if (alerta.tipo === "vespera") {
          const [a, m, d] = alerta.prazo.split("-");
          // eslint-disable-next-line no-await-in-loop
          const ok = await tarefaPara(
            companyId,
            os,
            `Prazo vencendo: O.S. ${numero} entrega ${d}/${m}`,
            `${equipamento} de ${os.customerName || "cliente"}. Prazo combinado com o cliente: ${d}/${m}/${a}. ` +
              "Se não der, avise o cliente antes."
          );
          // eslint-disable-next-line no-await-in-loop
          if (ok) await os.update({ alertaPrazoPara: alerta.prazo });
        } else {
          // eslint-disable-next-line no-await-in-loop
          const ok = await tarefaPara(
            companyId,
            os,
            `Orçamento atrasado: O.S. ${numero} (${alerta.diasUteis} dias úteis)`,
            `${equipamento} de ${os.customerName || "cliente"} está sem orçamento há ${alerta.diasUteis} dias úteis.`
          );
          // eslint-disable-next-line no-await-in-loop
          if (ok) await os.update({ alertaOrcamentoEm: new Date() });
        }
      } catch (err: any) {
        logger.warn(`[O.S. alertas] O.S. ${os.id}: tarefa de ${alerta.tipo} não criada (${err?.message || err})`);
      }
    }
  }
};

const daEmpresa = async (companyId: number, config: LembretesConfig, agora: number): Promise<void> => {
  const ativadoEm = new Date(config.ativadoEm as string);
  const ou: any[] = [];
  // O orçamento filtra pela data de entrada no status no `decidirLembrete`
  // (vem do histórico); aqui só corta o que mudou antes da régua existir.
  if (config.orcamento.enabled) {
    ou.push({ status: "orcamento", updatedAt: { [Op.gte]: ativadoEm } });
  }
  if (config.retirada.enabled || config.abandono.enabled) {
    ou.push({
      status: "concluido",
      retiradoEm: null,
      abandonadoEm: null,
      closedAt: { [Op.gte]: ativadoEm }
    });
  }
  if (!ou.length) return;

  const where: any = { companyId, [Op.or]: ou };
  const ordens = await ServiceOrder.findAll({
    where,
    include: [{ model: Contact, as: "contact", attributes: ["id", "name", "number"] }],
    order: [["updatedAt", "ASC"]],
    limit: MAX_POR_RODADA * 4
  });

  let enviados = 0;
  for (const os of ordens) {
    if (enviados >= MAX_POR_RODADA) break;
    const decisao = decidirLembrete(os, config, agora);
    if (decisao.acao === "nada") continue;
    try {
      if (decisao.acao === "abandonar") {
        // eslint-disable-next-line no-await-in-loop
        await abandonar(companyId, os, decisao.dias);
      } else {
        // eslint-disable-next-line no-await-in-loop
        const ok = await lembrar(companyId, config, os, decisao.casas);
        if (ok) enviados += 1;
      }
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(`[O.S. lembretes] O.S. ${os.id} (empresa ${companyId}): ${err?.message || err}`);
    }
  }
};

const abandonar = async (companyId: number, os: ServiceOrder, dias: number): Promise<void> => {
  await os.update({ abandonadoEm: new Date() });
  const numero = formatServiceOrderNumber(os.number);
  const equipamento = [os.equipmentType, os.brand, os.model].filter(Boolean).join(" ");

  // A tarefa é o que a oficina vê; a falha dela não desfaz o abandono.
  const autor = os.technicianId || os.userId;
  if (autor) {
    try {
      await CriarTarefaService({
        companyId,
        actorId: autor,
        userId: null,
        contactId: os.contactId || null,
        title: `O.S. ${numero} abandonada (${dias} dias pronta sem retirada)`,
        description:
          `${equipamento || "Equipamento"} de ${os.customerName || "cliente"}. ` +
          `Pronta desde ${new Date(os.closedAt).toLocaleDateString("pt-BR")}, nunca retirada. ` +
          "Conferir o histórico de lembretes na conversa antes de destinar o aparelho."
      });
    } catch (err: any) {
      logger.warn(`[O.S. lembretes] O.S. ${os.id}: abandonada, mas a tarefa não foi criada (${err?.message || err})`);
    }
  }

  // O aviso de tela é cortesia: sem socket (ou com falha nele) o abandono já
  // está gravado e a tarefa criada.
  try {
    emitServiceOrder(companyId, "update", await reloadServiceOrder(os.id));
  } catch (err: any) {
    logger.warn(`[O.S. lembretes] O.S. ${os.id}: abandono gravado, aviso de tela falhou (${err?.message || err})`);
  }
  logger.info(`[O.S. lembretes] O.S. ${os.id} (empresa ${companyId}) marcada como abandonada após ${dias} dias`);
};

/** Manda um lembrete. Devolve true só quando saiu (e então conta a casa). */
const lembrar = async (
  companyId: number,
  config: LembretesConfig,
  os: ServiceOrder,
  casas: number
): Promise<boolean> => {
  const regra = os.status === "orcamento" ? config.orcamento : config.retirada;
  const rotulo = os.status === "orcamento" ? "orçamento" : "retirada";
  const template: TemplateDoLembrete | null = regra.template;

  const destino = await ResolverDestinoDaOsService({ serviceOrder: os, companyId, criarContato: false });
  // Contato sem atendimento: só com template vale abrir (sem ele a janela
  // fechada recusaria o texto) — mesma régua do aviso de status.
  if (!destino.ticketId && destino.contactId && template) {
    destino.ticketId = await abrirAtendimentoParaOs(destino.contactId, companyId);
  }
  if (!destino.ticketId) {
    logger.info(`[O.S. lembretes] O.S. ${os.id}: ${rotulo} sem atendimento para lembrar (${destino.motivo})`);
    return false;
  }

  const ultima = await Message.findOne({
    where: { ticketId: destino.ticketId },
    attributes: ["createdAt"],
    order: [["createdAt", "DESC"]]
  });
  if (ultima && Date.now() - new Date(ultima.createdAt).getTime() < CONVERSA_RECENTE_MS) {
    logger.info(`[O.S. lembretes] O.S. ${os.id}: conversa nas últimas 48 h — lembrete de ${rotulo} fica para depois`);
    return false;
  }

  const ticket = await ShowTicketService(destino.ticketId, companyId);
  const canal = ticket.whatsapp?.channel;
  const dentroDaJanela =
    !canalTemJanela(canal) || janelaAberta(await ultimaEntradaDoTicket(ticket.id, companyId));

  if (dentroDaJanela) {
    const body = renderNotificationMessage(regra.texto, os);
    if (!body) return false;
    await SendWhatsAppMessage({ body, ticket, autor: AUTOR_SISTEMA });
  } else {
    if (!template || !CANAIS_COM_TEMPLATE.includes(canal)) {
      logger.info(`[O.S. lembretes] O.S. ${os.id}: janela fechada e sem template de ${rotulo} — não lembrado`);
      return false;
    }
    const { variaveis, vazias } = variaveisDoTemplate({ enabled: true, ...template }, os);
    if (vazias.length) {
      logger.warn(`[O.S. lembretes] O.S. ${os.id}: template "${template.name}" usa ${vazias.join(", ")} e a O.S. está sem — não lembrado`);
      return false;
    }
    // Template pendente/recusado lança: a casa não conta e tenta amanhã.
    await EnviarTemplatePeloCanal({
      ticket,
      templateName: template.name,
      languageCode: template.languageCode,
      components: montarComponentes({ manualVariables: variaveis }),
      autor: AUTOR_SISTEMA
    });
  }

  await os.update({ lembretesEnviados: casas, ultimoLembreteEm: new Date() });
  logger.info(`[O.S. lembretes] O.S. ${os.id} (empresa ${companyId}): lembrete ${casas} de ${rotulo} enviado`);
  return true;
};

export default EnviarLembretesDaOsService;
