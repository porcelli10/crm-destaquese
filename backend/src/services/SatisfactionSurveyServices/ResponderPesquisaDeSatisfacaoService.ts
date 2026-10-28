import { Op } from "sequelize";
import Setting from "../../models/Setting";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import SatisfactionSurvey from "../../models/SatisfactionSurvey";
import formatBody from "../../helpers/Mustache";
import { AUTOR_SISTEMA, camposDoAutor } from "../../helpers/autorDaMensagem";
import {
  AGRADECIMENTO_PADRAO,
  CHAVE_AGRADECIMENTO,
  lerNota,
  rotuloDaNota,
  textoOuPadrao
} from "../../helpers/pesquisaDeSatisfacao";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { sendOfficialText } from "../WABAServices/whatsappOfficialApi";
import { logger } from "../../utils/logger";

interface Request {
  companyId: number;
  whatsapp: Whatsapp;
  contact: Contact;
  /** A mensagem crua do webhook da Cloud API. */
  msg: any;
}

/**
 * O cliente respondeu a pesquisa de satisfação?
 *
 * Chamado pelo webhook oficial ANTES do `FindOrCreateTicketService`, porque
 * aquele reabre o atendimento fechado em `pending`: sem isto, o "5" do cliente
 * ressuscitaria na fila um atendimento que acabou de ser finalizado, e o
 * agente de IA responderia a nota.
 *
 * Devolve `consumida: true` quando a mensagem ERA a resposta — e aí o webhook
 * não faz mais nada com ela. `consumida: false` é o caminho normal.
 *
 * Uma mensagem que NÃO é nota encerra a pesquisa em aberto. Quem escreveu
 * outra coisa começou outra conversa, e um "3" mandado minutos depois
 * ("3 unidades", a resposta a uma pergunta da IA) não pode virar uma nota.
 *
 * ## Quem escreveu em vez de dar nota volta para quem o atendeu (2026-10-28)
 *
 * Nesse caso a saída traz `reabrirPara`: o atendente avaliado pela pesquisa.
 * O webhook reabre o atendimento JÁ com esse dono, em vez de deixá-lo cair em
 * `pending` e acordar o agente de IA. Medido na IBTECH em 7 dias: 663
 * pesquisas, 82 respondidas com frase ("foi encerrado?", "não tive
 * respostas", "tô esperando a atualização") — a finalização RETOMA o agente,
 * ele lia a frase sem saber da pesquisa, transferia de volta para o Suporte e,
 * como a equipe tinha falado há pouco, transferia CALADO: o cliente ficava sem
 * resposta e o card voltava para a fila que acabara de ser esvaziada (12 em 7
 * dias). Pesquisa sem atendente (fechada por automação) segue como antes.
 *
 * NUNCA lança: na dúvida a mensagem segue o caminho normal — perder uma
 * avaliação custa menos que perder a mensagem do cliente.
 */
export interface RespostaDaPesquisa {
  /** A mensagem ERA a nota: o webhook não faz mais nada com ela. */
  consumida: boolean;
  /** O atendente avaliado, quando a mensagem veio no lugar da nota. */
  reabrirPara?: number | null;
}

const SEGUE_O_CAMINHO_NORMAL: RespostaDaPesquisa = { consumida: false };

const ResponderPesquisaDeSatisfacaoService = async ({
  companyId,
  whatsapp,
  contact,
  msg
}: Request): Promise<RespostaDaPesquisa> => {
  try {
    const agora = new Date();

    const pesquisa = await SatisfactionSurvey.findOne({
      where: {
        companyId,
        contactId: contact.id,
        answeredAt: null,
        expiresAt: { [Op.gt]: agora }
      },
      order: [["sentAt", "DESC"]]
    });
    if (!pesquisa) return SEGUE_O_CAMINHO_NORMAL;

    const corpo =
      msg?.text?.body ||
      msg?.interactive?.list_reply?.title ||
      msg?.interactive?.button_reply?.title ||
      "";
    const nota = lerNota(
      corpo,
      msg?.interactive?.list_reply?.id || msg?.interactive?.button_reply?.id
    );

    if (nota === null) {
      await pesquisa.update({ expiresAt: agora });
      return { consumida: false, reabrirPara: pesquisa.userId ?? null };
    }

    /*
     * Condicional no banco: duas respostas chegando juntas (o cliente tocou
     * duas vezes) não gravam duas notas. A segunda segue como mensagem comum.
     */
    const [gravadas] = await SatisfactionSurvey.update(
      { rate: nota, answeredAt: agora },
      { where: { id: pesquisa.id, answeredAt: null } }
    );
    if (!gravadas) return SEGUE_O_CAMINHO_NORMAL;

    // A resposta entra na conversa avaliada, que continua FECHADA.
    await CreateMessageService({
      messageData: {
        id: msg.id,
        ticketId: pesquisa.ticketId,
        contactId: contact.id,
        body: rotuloDaNota(nota),
        fromMe: false,
        read: true,
        mediaType: "conversation"
      },
      companyId
    });

    await agradecer({ companyId, whatsapp, contact, ticketId: pesquisa.ticketId });

    logger.info(
      `[pesquisa] ticket ${pesquisa.ticketId}: nota ${nota} (empresa ${companyId})`
    );
    return { consumida: true };
  } catch (err: any) {
    logger.warn(
      `[pesquisa] erro ao ler a resposta do contato ${contact?.id}: ${err?.message}`
    );
    return SEGUE_O_CAMINHO_NORMAL;
  }
};

/** O agradecimento. Falhar aqui não desfaz a nota, que já está gravada. */
const agradecer = async ({
  companyId,
  whatsapp,
  contact,
  ticketId
}: {
  companyId: number;
  whatsapp: Whatsapp;
  contact: Contact;
  ticketId: number;
}): Promise<void> => {
  try {
    const setting = await Setting.findOne({
      where: { companyId, key: CHAVE_AGRADECIMENTO },
      attributes: ["value"]
    });
    const texto = formatBody(
      textoOuPadrao(setting?.value, AGRADECIMENTO_PADRAO),
      contact
    );

    const wamid = await sendOfficialText({
      whatsapp,
      to: contact.number,
      body: texto
    });

    if (wamid) {
      await CreateMessageService({
        messageData: {
          id: wamid,
          ticketId,
          body: texto,
          fromMe: true,
          read: true,
          mediaType: "conversation",
          ack: 1,
          ...camposDoAutor(AUTOR_SISTEMA)
        } as any,
        companyId
      });
    }
  } catch (err: any) {
    logger.warn(
      `[pesquisa] nao mandei o agradecimento ao contato ${contact.id}: ${
        err?.response?.data?.error?.message || err?.message
      }`
    );
  }
};

export default ResponderPesquisaDeSatisfacaoService;
