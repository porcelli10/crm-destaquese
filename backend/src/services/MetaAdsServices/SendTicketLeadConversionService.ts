import RegistrarConversaoMetaService from "./RegistrarConversaoMetaService";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import TicketReferral from "../../models/TicketReferral";
import TicketCustomField from "../../models/TicketCustomField";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import MetaCredential from "../../models/MetaCredential";
import MetaAdAccount from "../../models/MetaAdAccount";
import { pixelDaConexao } from "./pixelDaConexao";
import { cardNaColunaDeAgendamento } from "../../helpers/colunaDoCard";
import { NOME_DO_CAMPO_DE_AGENDAMENTO } from "../ReportService/agendamento";
import {
  obterOuCriarDataset,
  enviarEvento,
  explicarErro,
  modoDeEnvio,
  nomeDoEventoNoModo
} from "./metaConversionsApi";

/**
 * Evento de AGENDAMENTO. É o nome de lead que a Conversions API for Business
 * Messaging aceita no WhatsApp; o "Lead" padrão de pixel é recusado.
 */
export const EVENTO_DE_AGENDAMENTO = "LeadSubmitted";
/** A Meta só atribui eventos até 7 dias depois do clique no anúncio. */
const JANELA_DE_ATRIBUICAO_MS = 7 * 24 * 3600 * 1000;

interface Request {
  ticketId: number;
  companyId: number;
}

type Resultado = { enviado: true } | { enviado: false; motivo: string };

/**
 * Devolve à Meta que o lead do anúncio AGENDOU (10/10/2026).
 *
 * A venda (Purchase) é rara e chega tarde; o agendamento acontece todo dia. Com
 * ele a campanha aprende a trazer quem agenda, e não só quem puxa conversa.
 *
 * "Agendou" = a mesma régua do relatório: o campo "Data de agendamento"
 * preenchido (é o agente que grava ao agendar) OU o card numa coluna de
 * agendamento (papel 'scheduled' ou nome "Agendado"). Idempotente: revalida
 * tudo no banco e trava por `leadConversionSentAt`. Nunca lança.
 */
const SendTicketLeadConversionService = async ({
  ticketId,
  companyId
}: Request): Promise<Resultado> => {
  try {
    const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
    if (!ticket) return { enviado: false, motivo: "ticket não encontrado" };

    // Primeiro o que é barato e descarta quase tudo: veio de anúncio?
    const referral = await TicketReferral.findOne({ where: { ticketId: ticket.id } });
    if (!referral?.ctwaClid) return { enviado: false, motivo: "atendimento não veio de anúncio" };
    if (referral.leadConversionSentAt) return { enviado: false, motivo: "agendamento já enviado" };

    const campos = await TicketCustomField.findAll({ where: { ticketId: ticket.id } });
    const temCampo = (campos || []).some(
      f =>
        String(f.name || "").trim().toLowerCase() === NOME_DO_CAMPO_DE_AGENDAMENTO &&
        String(f.value || "").trim() !== ""
    );
    const agendou = temCampo || (await cardNaColunaDeAgendamento(ticket.id, companyId));
    if (!agendou) return { enviado: false, motivo: "não agendou" };

    const desistir = (motivo: string): Resultado => {
      logger.info(`[meta-capi] ticket ${ticket.id} agendou mas o evento não saiu: ${motivo}`);
      return { enviado: false, motivo };
    };

    const clique = referral.createdAt ? new Date(referral.createdAt).getTime() : 0;
    if (clique && Date.now() - clique > JANELA_DE_ATRIBUICAO_MS) {
      return desistir("clique no anúncio tem mais de 7 dias (fora da janela da Meta)");
    }

    const whatsapp = ticket.whatsappId ? await Whatsapp.findByPk(ticket.whatsappId) : null;
    // Com mais de um pixel, o da WABA por onde o lead chegou (pixelDaConexao).
    const config = await pixelDaConexao(companyId, whatsapp);
    // Modo CRM: o evento vai casado por telefone/e-mail, sem depender da WABA.
    const modo = modoDeEnvio(config?.sendMode);
    const nomeEnviado = nomeDoEventoNoModo(EVENTO_DE_AGENDAMENTO, modo);

    if (modo !== "crm" && !whatsapp?.officialWabaId) {
      return desistir("conexão sem WABA (canal não oficial)");
    }
    const contato =
      modo === "crm" && ticket.contactId ? await Contact.findByPk(ticket.contactId) : null;

    const conta = await MetaAdAccount.findOne({
      where: { companyId, active: true },
      include: [{ model: MetaCredential }],
      order: [["id", "ASC"]]
    });
    const credential =
      conta?.credential || (await MetaCredential.findOne({ where: { companyId } }));
    if (!config && !credential?.accessToken) {
      return desistir("sem destino: configure o dataset em Anúncios (Meta) > Conversões");
    }

    const [reservados] = await TicketReferral.update(
      { leadConversionSentAt: new Date() } as any,
      { where: { id: referral.id, leadConversionSentAt: null } }
    );
    if (!reservados) return { enviado: false, motivo: "agendamento já enviado" };

    try {
      let datasetId = config?.datasetId || whatsapp?.metaDatasetId;
      const token = config?.accessToken || credential!.accessToken;
      if (!datasetId) {
        datasetId = await obterOuCriarDataset(whatsapp!.officialWabaId, credential!.accessToken);
        await whatsapp!.update({ metaDatasetId: datasetId });
      }
      await enviarEvento(datasetId, token, {
        eventName: EVENTO_DE_AGENDAMENTO,
        ctwaClid: referral.ctwaClid,
        wabaId: whatsapp?.officialWabaId,
        eventId: `crm-lead-ticket-${ticket.id}`,
        modo,
        contato: contato
        ? { phone: contato.number, email: contato.email, name: contato.name }
        : null
      });
      if (config) await config.update({ lastEventAt: new Date(), lastError: null });
      await RegistrarConversaoMetaService({
        companyId,
        ticketId: ticket.id,
        config,
        datasetId,
        eventName: nomeEnviado,
        eventId: `crm-lead-ticket-${ticket.id}`,
        origin: "agendamento"
      });
      logger.info(
        `[meta-capi] ${nomeEnviado} (${modo}) enviado ao dataset ${datasetId} (ticket ${ticket.id}, anúncio ${referral.sourceId})`
      );
      return { enviado: true };
    } catch (err) {
      // Libera a trava: o erro pode ser temporário (rede, token a renovar).
      await TicketReferral.update(
        { leadConversionSentAt: null } as any,
        { where: { id: referral.id } }
      );
      const motivo = explicarErro(err);
      if (config) await config.update({ lastError: motivo });
      await RegistrarConversaoMetaService({
        companyId,
        ticketId: ticket.id,
        config,
        datasetId: config?.datasetId || whatsapp?.metaDatasetId,
        eventName: nomeEnviado,
        eventId: `crm-lead-ticket-${ticket.id}`,
        origin: "agendamento",
        erro: motivo
      });
      logger.error(`[meta-capi] falha ao enviar o agendamento do ticket ${ticket.id}: ${motivo}`);
      return { enviado: false, motivo: "falha ao falar com a Meta" };
    }
  } catch (err) {
    logger.error(`[meta-capi] erro inesperado no agendamento do ticket ${ticketId}: ${err}`);
    return { enviado: false, motivo: "erro inesperado" };
  }
};

export default SendTicketLeadConversionService;
