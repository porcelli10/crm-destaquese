import { Op } from "sequelize";
import Setting from "../../models/Setting";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Whatsapp from "../../models/Whatsapp";
import SatisfactionSurvey from "../../models/SatisfactionSurvey";
import formatBody from "../../helpers/Mustache";
import { AUTOR_SISTEMA, camposDoAutor } from "../../helpers/autorDaMensagem";
import { janelaAberta } from "../../helpers/janelaDeConversa";
import {
  CHAVE_LIGADA,
  CHAVE_PERGUNTA,
  ESCALA,
  PERGUNTA_PADRAO,
  VALIDADE_MS,
  idDaOpcao,
  pesquisaLigada,
  textoDaPergunta,
  textoOuPadrao
} from "../../helpers/pesquisaDeSatisfacao";
import {
  BLOQUEIO_DA_PESQUISA_AO_FINALIZAR_DIAS,
  ORIGEM_COLUNA
} from "../../helpers/pesquisaPorColuna";
import ultimaEntradaDoTicket from "../MessageServices/UltimaEntradaDoTicketService";
import CreateMessageService from "../MessageServices/CreateMessageService";
import { sendOfficialList } from "../WABAServices/whatsappOfficialApi";
import { logger } from "../../utils/logger";

interface Request {
  ticket: Ticket;
  companyId: number;
  /** Quem clicou em Finalizar. Sem pessoa, não há pesquisa. */
  actionUserId?: number | string | null;
  /** Quem atendeu — o dono do atendimento ANTES de finalizar. */
  atendenteId?: number | null;
  atendenteNome?: string | null;
}

export type MotivoSemPesquisa =
  | "desligada"
  | "sem_pessoa"
  | "grupo"
  | "canal"
  | "janela_fechada"
  | "pesquisa_da_coluna"
  | "falhou";

interface Resultado {
  enviada: boolean;
  motivo?: MotivoSemPesquisa;
}

/** Até 1.024 na Meta; a pergunta já vem limitada a 500 pela tela. */
const LIMITE_DO_CORPO_DA_LISTA = 1024;

/**
 * Manda a pesquisa de satisfação ao cliente de um atendimento que acabou de
 * ser FINALIZADO.
 *
 * Quando NÃO manda, e por quê:
 *
 * - **Sem pessoa por trás** (`actionUserId` nulo). O fechamento por
 *   inatividade, a automação de coluna, o `/encerrar` da IA e os scripts de
 *   limpeza também finalizam — uma limpeza de 300 atendimentos parados viraria
 *   300 pesquisas para gente que nem lembra da conversa. A pesquisa é sobre um
 *   atendimento que alguém concluiu.
 * - **Grupo.** Não há a quem perguntar.
 * - **Canal que não é o oficial.** É o único em que a resposta é lida (e são
 *   70 das 82 conexões). Mandar por um canal que não sabe ler a nota reabriria
 *   o atendimento com um "5" dentro.
 * - **Janela de 24h fechada.** Sem template, por decisão: a pesquisa sai logo
 *   depois de uma conversa, e quase sempre a janela está aberta. Quando não
 *   está, a Meta recusaria.
 *
 * NUNCA lança: roda depois de o atendimento já estar finalizado, e é
 * disparada sem `await` — uma rejeição solta derrubaria o processo.
 */
const EnviarPesquisaDeSatisfacaoService = async ({
  ticket,
  companyId,
  actionUserId,
  atendenteId,
  atendenteNome
}: Request): Promise<Resultado> => {
  try {
    if (!actionUserId) return { enviada: false, motivo: "sem_pessoa" };
    if (ticket.isGroup) return { enviada: false, motivo: "grupo" };
    if (!ticket.whatsappId) return { enviada: false, motivo: "canal" };

    const settings = await Setting.findAll({
      where: {
        companyId,
        key: { [Op.in]: [CHAVE_LIGADA, CHAVE_PERGUNTA] }
      },
      attributes: ["key", "value"]
    });
    const valor = (chave: string) =>
      settings.find(s => s.key === chave)?.value;

    if (!pesquisaLigada(valor(CHAVE_LIGADA))) {
      return { enviada: false, motivo: "desligada" };
    }

    // A conexão COMPLETA: o include do ticket não traz o token, de propósito.
    const whatsapp = await Whatsapp.findOne({
      where: { id: ticket.whatsappId, companyId }
    });
    if (!whatsapp || whatsapp.channel !== "official") {
      return { enviada: false, motivo: "canal" };
    }

    const ultima = await ultimaEntradaDoTicket(ticket.id, companyId);
    if (!janelaAberta(ultima)) {
      return { enviada: false, motivo: "janela_fechada" };
    }

    const contact =
      ticket.contact ||
      (await Contact.findOne({ where: { id: ticket.contactId, companyId } }));
    if (!contact) return { enviada: false, motivo: "falhou" };

    /*
     * Quem recebeu a pesquisa da COLUNA (a da entrega, antes do Google) há
     * poucos dias não recebe esta também: duas pesquisas para o mesmo cliente
     * é o que a troca de modelo quis evitar.
     */
    const recente = await SatisfactionSurvey.count({
      where: {
        companyId,
        contactId: contact.id,
        origem: ORIGEM_COLUNA,
        sentAt: {
          [Op.gte]: new Date(
            Date.now() -
              BLOQUEIO_DA_PESQUISA_AO_FINALIZAR_DIAS * 24 * 60 * 60 * 1000
          )
        }
      }
    });
    if (recente) return { enviada: false, motivo: "pesquisa_da_coluna" };

    const pergunta = formatBody(
      textoOuPadrao(valor(CHAVE_PERGUNTA), PERGUNTA_PADRAO),
      contact
    ).slice(0, LIMITE_DO_CORPO_DA_LISTA);

    const wamid = await sendOfficialList({
      whatsapp,
      to: contact.number,
      body: pergunta,
      button: "Avaliar",
      rows: ESCALA.map(o => ({
        id: idDaOpcao(o.nota),
        title: `${o.nota} - ${o.rotulo}`
      }))
    });

    const agora = new Date();

    /*
     * Uma pesquisa em aberto por contato: a anterior, se ainda valer, é
     * encerrada. Duas em aberto fariam o "5" do cliente cair na avaliação do
     * atendimento errado — a do mais recente é a que ele acabou de receber.
     */
    await SatisfactionSurvey.update(
      { expiresAt: agora },
      {
        where: {
          companyId,
          contactId: contact.id,
          answeredAt: null,
          expiresAt: { [Op.gt]: agora }
        }
      }
    );

    await SatisfactionSurvey.create({
      companyId,
      ticketId: ticket.id,
      contactId: contact.id,
      whatsappId: whatsapp.id,
      userId: atendenteId || null,
      userName: atendenteNome || null,
      sentAt: agora,
      expiresAt: new Date(agora.getTime() + VALIDADE_MS)
    } as any);

    /*
     * Na conversa fica o texto COM a escala: quem abrir o atendimento vê o que
     * o cliente recebeu, inclusive as opções. Não vai para a integração do
     * agente de IA (DispatchOfficialIntegration): uma mensagem nossa chegando
     * lá depois do `ticket.closed` seria lida como "humano assumiu" e pausaria
     * o robô no contato que acabou de ser devolvido a ele.
     */
    if (wamid) {
      await CreateMessageService({
        messageData: {
          id: wamid,
          ticketId: ticket.id,
          body: textoDaPergunta(pergunta),
          fromMe: true,
          read: true,
          mediaType: "conversation",
          ack: 1,
          ...camposDoAutor(AUTOR_SISTEMA)
        } as any,
        companyId
      });
    }

    return { enviada: true };
  } catch (err: any) {
    logger.warn(
      `[pesquisa] nao mandei a pesquisa do ticket ${ticket?.id}: ${
        err?.response?.data?.error?.message || err?.message
      }`
    );
    return { enviada: false, motivo: "falhou" };
  }
};

export default EnviarPesquisaDeSatisfacaoService;
