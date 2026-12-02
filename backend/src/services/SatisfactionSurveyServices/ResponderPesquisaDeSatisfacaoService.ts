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
import {
  ESCALA_3,
  vaiParaSuporte,
  lerConfigGravada,
  lerOpcao,
  respostaParaOpcao,
  rotuloDaOpcao
} from "../../helpers/pesquisaPorColuna";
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

    /*
     * `msg.button` é o botão de resposta rápida de TEMPLATE (a pesquisa da
     * coluna); `interactive` é a lista e o botão de mensagem de sessão.
     */
    const corpo =
      msg?.text?.body ||
      msg?.interactive?.list_reply?.title ||
      msg?.interactive?.button_reply?.title ||
      msg?.button?.text ||
      "";
    const idDaResposta =
      msg?.interactive?.list_reply?.id ||
      msg?.interactive?.button_reply?.id ||
      msg?.button?.payload ||
      null;

    if (pesquisa.escala === ESCALA_3) {
      return await responderEscala3({
        pesquisa,
        companyId,
        whatsapp,
        contact,
        msg,
        corpo,
        idDaResposta,
        agora
      });
    }

    const nota = lerNota(corpo, idDaResposta);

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

/**
 * A resposta da pesquisa da COLUNA (Excelente / Boa / Pode melhorar).
 *
 * - Excelente e Boa: agradece e manda o link do Google.
 * - Pode melhorar: pede desculpas, manda o link junto quando a ação tem
 *   `linkParaTodos` (o padrão — ver helpers/pesquisaPorColuna), põe o
 *   atendimento no Suporte e pausa o agente de IA, para a reclamação que vem
 *   a seguir ser lida por uma pessoa.
 *
 * Nada disso depende do agente: é o CRM que responde. É o que fecha o buraco
 * da pesquisa pelo prompt, em que a nota ficava sem resposta quando o agente
 * estava pausado ou o atendimento estava com a equipe.
 *
 * Mensagem que não é um dos três botões encerra a pesquisa e segue o caminho
 * normal — sem `reabrirPara`: esta pesquisa não avalia um atendente.
 */
const responderEscala3 = async ({
  pesquisa,
  companyId,
  whatsapp,
  contact,
  msg,
  corpo,
  idDaResposta,
  agora
}: {
  pesquisa: SatisfactionSurvey;
  companyId: number;
  whatsapp: Whatsapp;
  contact: Contact;
  msg: any;
  corpo: string;
  idDaResposta: string | null;
  agora: Date;
}): Promise<RespostaDaPesquisa> => {
  const opcao = lerOpcao(corpo, idDaResposta);

  if (opcao === null) {
    await pesquisa.update({ expiresAt: agora });
    return SEGUE_O_CAMINHO_NORMAL;
  }

  const [gravadas] = await SatisfactionSurvey.update(
    { rate: opcao, answeredAt: agora },
    { where: { id: pesquisa.id, answeredAt: null } }
  );
  if (!gravadas) return SEGUE_O_CAMINHO_NORMAL;

  await CreateMessageService({
    messageData: {
      id: msg.id,
      ticketId: pesquisa.ticketId,
      contactId: contact.id,
      body: rotuloDaOpcao(opcao),
      fromMe: false,
      read: true,
      mediaType: "conversation"
    },
    companyId
  });

  const config = lerConfigGravada(pesquisa.config);
  const { texto, comLink } = respostaParaOpcao(opcao, config);

  try {
    const wamid = await sendOfficialText({
      whatsapp,
      to: contact.number,
      body: texto
    });
    if (wamid) {
      await CreateMessageService({
        messageData: {
          id: wamid,
          ticketId: pesquisa.ticketId,
          body: texto,
          fromMe: true,
          read: true,
          mediaType: "conversation",
          ack: 1,
          ...camposDoAutor(AUTOR_SISTEMA)
        } as any,
        companyId
      });
      if (comLink) {
        await SatisfactionSurvey.update(
          { googleLinkSentAt: new Date() },
          { where: { id: pesquisa.id } }
        );
      }
    }
  } catch (err: any) {
    logger.warn(
      `[pesquisa-coluna] nao mandei a resposta ao contato ${contact.id}: ${
        err?.response?.data?.error?.message || err?.message
      }`
    );
  }

  if (vaiParaSuporte(opcao, config)) {
    await encaminharAoSuporte(pesquisa.ticketId, companyId);
  }

  logger.info(
    `[pesquisa-coluna] ticket ${pesquisa.ticketId}: "${rotuloDaOpcao(
      opcao
    )}"${comLink ? " + link do Google" : ""} (empresa ${companyId})`
  );
  return { consumida: true };
};

/**
 * "Pode melhorar": o atendimento vai para o Suporte e o agente de IA pausa.
 *
 * Atendimento FECHADO volta para a fila primeiro — a aba Suporte é `pending`
 * com a etiqueta, e uma etiqueta num atendimento encerrado não aparece em
 * lugar nenhum. Atendimento ACEITO fica com quem aceitou, e essa pessoa é
 * avisada no meio da tela: foi assim que um "Pode melhorar" da MapCell ficou
 * 8 dias sem resposta.
 *
 * Imports tardios: estes serviços puxam o UpdateTicketService, e este arquivo
 * é carregado pelo webhook (ciclo de carga).
 */
const encaminharAoSuporte = async (
  ticketId: number,
  companyId: number
): Promise<void> => {
  try {
    const Ticket = (await import("../../models/Ticket")).default;
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "status", "userId"]
    });
    if (!ticket) return;

    if (ticket.status === "closed") {
      const UpdateTicketService = (
        await import("../TicketServices/UpdateTicketService")
      ).default;
      await UpdateTicketService({
        ticketData: { status: "pending", userId: null },
        ticketId,
        companyId,
        actionUserId: null,
        actionOrigin: "system",
        paraFilaDeSuporte: true
      } as any);
    }

    const EnviarParaSuporteService = (
      await import("../TicketServices/EnviarParaSuporteService")
    ).default;
    const r = await EnviarParaSuporteService({
      ticketId,
      companyId,
      manterAceito: true
    });

    if (r.mantidoComAEquipe && ticket.userId) {
      const AvisarNoPainelService = (
        await import("../TicketServices/AvisarNoPainelService")
      ).default;
      await AvisarNoPainelService({
        ticketId,
        companyId,
        userIds: [ticket.userId],
        mensagem:
          "O cliente respondeu \"Pode melhorar\" na pesquisa de satisfação. Veja o que aconteceu.",
        automacao: "Pesquisa de satisfação",
        central: true
      });
    }

    const ControlarAgenteDeIaService = (
      await import("../TicketServices/ControlarAgenteDeIaService")
    ).default;
    await ControlarAgenteDeIaService({
      ticketId,
      companyId,
      acao: "pausar",
      automacao: "Pesquisa de satisfação"
    });
  } catch (err: any) {
    logger.warn(
      `[pesquisa-coluna] "Pode melhorar" no ticket ${ticketId} nao foi para o Suporte: ${err?.message}`
    );
  }
};

export default ResponderPesquisaDeSatisfacaoService;
