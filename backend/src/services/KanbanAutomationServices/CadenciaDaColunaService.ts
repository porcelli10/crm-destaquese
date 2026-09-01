import { Op } from "sequelize";

import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import cadenciaQueue from "../../libs/cadenciaQueue";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import SendSmsService from "../SmsServices/SendSmsService";
import SendEmailService from "../EmailServices/SendEmailService";
import EnviarTemplatePeloCanal from "../TemplateServices/EnviarTemplatePeloCanal";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { ehTelefoneBrasileiro } from "../../helpers/numeroBrasileiro";
import formatBody from "../../helpers/Mustache";
import {
  alcancaContato,
  atrasoEmMs,
  normalizarCanais
} from "../../helpers/canaisDaCampanha";
import { logger } from "../../utils/logger";

/**
 * A cadencia da coluna: o card entra, e AQUELE lead recebe uma sequencia.
 *
 * ## Por que uma fila, e nao o `delay` que a automacao ja tinha
 *
 * O `case "delay"` da automacao e um `sleep` DENTRO da execucao: ele segura o
 * processo. Serve para separar duas mensagens por alguns segundos e nada mais
 * — "manda o SMS daqui a duas horas" seguraria um worker por duas horas.
 *
 * Aqui cada etapa vira um job com `delay` proprio, que e como a campanha
 * multicanal ja escalona os canais dela. A diferenca e o alvo: la e uma lista,
 * aqui e um contato so.
 */

export interface EtapaDaCadencia {
  companyId: number;
  ticketId: number;
  /** a coluna que disparou; e por ela que a cadencia sabe se ainda vale */
  tagId?: number | null;
  canal: any;
  /** quando a cadencia comecou — a regua da guarda de resposta */
  iniciadaEm: string;
  pararSeResponder: boolean;
  /** so para o log dizer de qual automacao veio */
  automacao?: string | null;
}

/**
 * Poe as etapas na fila.
 *
 * NUNCA lanca: roda no meio da fila de acoes da automacao, entre mandar
 * template e mover card. Um erro ao AGENDAR nao pode derrubar o que ja
 * aconteceu nem a acao seguinte.
 */
export const agendarCadencia = async ({
  companyId,
  ticket,
  tagId,
  acao,
  automacao
}: {
  companyId: number;
  ticket: any;
  tagId?: number | null;
  acao: any;
  automacao?: string | null;
}): Promise<number> => {
  try {
    const canais = normalizarCanais(acao?.channels);

    if (!canais.length) {
      logger.warn(
        `[cadencia] automacao sem canal nenhum (ticket ${ticket?.id}) — nada agendado`
      );
      return 0;
    }

    const iniciadaEm = new Date().toISOString();
    let agendadas = 0;

    for (const canal of canais) {
      /*
       * O contato que o canal nao alcanca e PULADO no agendamento, e nao na
       * hora de disparar: sem isso a fila carregaria uma etapa que so existe
       * para falhar duas horas depois, e o log diria "sem e-mail" quando o
       * que houve foi ninguem nunca ter cadastrado um.
       */
      if (!alcancaContato(canal.channel, ticket?.contact || {})) {
        logger.info(
          `[cadencia] ticket ${ticket?.id} fora do canal ${canal.channel}: falta o dado de contato`
        );
        continue;
      }

      await cadenciaQueue.add(
        "Etapa",
        {
          companyId,
          ticketId: ticket.id,
          tagId: tagId ?? null,
          canal,
          iniciadaEm,
          pararSeResponder: acao?.pararSeResponder !== false,
          automacao
        } as EtapaDaCadencia,
        { delay: atrasoEmMs(canal), removeOnComplete: true }
      );

      agendadas += 1;
    }

    logger.info(
      `[cadencia] ticket ${ticket?.id}: ${agendadas} etapa(s) agendada(s)`
    );

    return agendadas;
  } catch (err: any) {
    logger.error(`[cadencia] falha ao agendar: ${err.message}`);
    return 0;
  }
};

/**
 * As duas guardas que impedem a cadencia de atropelar a conversa.
 *
 * Elas existem por um caso real, registrado no repositorio do agente
 * (Claudio/iC Store, 31/07): o follow-up cutucou o cliente TRES vezes por cima
 * do atendente. Uma sequencia agendada nao sabe o que aconteceu depois que ela
 * foi agendada — e o que costuma acontecer e alguem responder.
 *
 * Devolve o motivo quando a etapa deve ser CANCELADA, ou `null` para seguir.
 */
const porQueNaoDisparar = async (
  etapa: EtapaDaCadencia
): Promise<string | null> => {
  /*
   * 1. O card saiu da coluna.
   *
   * A cadencia e DAQUELA coluna: o card ter saido quer dizer que o estado que
   * a justificava mudou. E tambem o botao de cancelar que a pessoa ja tem sem
   * precisar de tela nova — arrastar o card para.
   */
  if (etapa.tagId) {
    const aindaNaColuna = await TicketTag.findOne({
      where: { ticketId: etapa.ticketId, tagId: etapa.tagId }
    });

    if (!aindaNaColuna) {
      return "o card saiu da coluna";
    }
  }

  if (!etapa.pararSeResponder) return null;

  /*
   * 2. O cliente respondeu depois que a cadencia comecou.
   *
   * `fromMe: false` e o cliente falando. Seguir cutucando quem acabou de
   * responder e o defeito que esta guarda existe para evitar — e ele nao
   * aparece em log nenhum, aparece na conversa.
   */
  const resposta = await Message.findOne({
    where: {
      ticketId: etapa.ticketId,
      fromMe: false,
      createdAt: { [Op.gt]: new Date(etapa.iniciadaEm) }
    }
  });

  return resposta ? "o cliente respondeu" : null;
};

/**
 * Dispara UMA etapa da cadencia.
 *
 * NUNCA lanca: quem chama e o processador da fila, e uma etapa que estoura nao
 * pode derrubar as das outras pessoas.
 */
export const dispararEtapaDaCadencia = async (
  etapa: EtapaDaCadencia
): Promise<void> => {
  try {
    const motivo = await porQueNaoDisparar(etapa);

    if (motivo) {
      logger.info(
        `[cadencia] etapa ${etapa.canal?.channel} do ticket ${etapa.ticketId} cancelada: ${motivo}`
      );
      return;
    }

    const ticket = await ShowTicketService(etapa.ticketId, etapa.companyId);
    const canal = etapa.canal || {};
    const contato = ticket.contact;

    if (canal.channel === "sms") {
      const numero = contato?.number || "";

      /*
       * `Contact.number` nem sempre e telefone: no Instagram Direct ele guarda
       * o IGSID, de 17 digitos. A validacao do `SendSmsService` so exige 10,
       * entao o IGSID passaria e o provedor cobraria a tentativa. Mesma guarda
       * do `case "sms"` da automacao.
       */
      if (!ehTelefoneBrasileiro(numero)) {
        logger.warn(
          `[cadencia] SMS nao enviado: ${numero} nao tem cara de telefone brasileiro (ticket ${ticket.id})`
        );
        return;
      }

      const r = await SendSmsService({
        companyId: etapa.companyId,
        numero,
        texto: formatBody(canal.message || "", contato),
        origem: `cadencia-kanban${etapa.automacao ? `:${etapa.automacao}` : ""}`
      });

      logger.info(
        `[cadencia] SMS do ticket ${ticket.id}: ${r.ok ? "enviado" : `NAO enviado — ${r.motivo}`}`
      );
      return;
    }

    if (canal.channel === "email") {
      const email = contato?.email;

      if (!email) {
        logger.warn(`[cadencia] ticket ${ticket.id} sem e-mail`);
        return;
      }

      const r = await SendEmailService({
        companyId: etapa.companyId,
        para: email,
        assunto: formatBody(canal.subject || "", contato),
        texto: formatBody(canal.message || "", contato),
        origem: `cadencia-kanban${etapa.automacao ? `:${etapa.automacao}` : ""}`
      });

      logger.info(
        `[cadencia] e-mail do ticket ${ticket.id}: ${r.ok ? "enviado" : `NAO enviado — ${r.motivo}`}`
      );
      return;
    }

    /*
     * WhatsApp. O template vence o texto livre quando os dois existem: quem
     * escolheu um template escolheu a garantia de sair mesmo com a janela de
     * 24h fechada, que e o caso mais provavel numa etapa atrasada.
     */
    if (canal.templateName) {
      await EnviarTemplatePeloCanal({
        ticket,
        templateName: canal.templateName,
        languageCode: canal.templateLanguage || "pt_BR"
      });

      logger.info(
        `[cadencia] template ${canal.templateName} enviado no ticket ${ticket.id}`
      );
      return;
    }

    if (canal.message) {
      await SendWhatsAppMessage({
        body: formatBody(canal.message, contato),
        ticket,
        autor: AUTOR_SISTEMA
      });

      logger.info(`[cadencia] mensagem enviada no ticket ${ticket.id}`);
    }
  } catch (err: any) {
    logger.error(
      `[cadencia] erro na etapa ${etapa?.canal?.channel} do ticket ${etapa?.ticketId}: ${err.message}`
    );
  }
};
