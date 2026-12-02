import { Op } from "sequelize";
import Whatsapp from "../../models/Whatsapp";
import SatisfactionSurvey from "../../models/SatisfactionSurvey";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import {
  ESCALA_3,
  ORIGEM_COLUNA,
  VALIDADE_MS,
  configDaAcao,
  momentoDoEnvio,
  rotuloDoMomento
} from "../../helpers/pesquisaPorColuna";
import automacaoAdiadaQueue from "../../libs/automacaoAdiadaQueue";
import EnviarTemplatePeloCanal from "../TemplateServices/EnviarTemplatePeloCanal";
import { logger } from "../../utils/logger";

interface Request {
  /** O ticket como o `ShowTicketService` devolve (com contato). */
  ticket: any;
  companyId: number;
  /** A ação da automação: templateName, languageCode, googleUrl, textos... */
  acao: any;
  automationId?: number | null;
  /** A coluna que disparou: o envio agendado confere se o card continua nela. */
  tagId?: number | null;
  /**
   * Chamado pelo job da pesquisa agendada: envia agora, mesmo com
   * `atrasoDias` na ação (senão agendaria de novo, para sempre).
   */
  daFila?: boolean;
}

interface Resultado {
  enviada: boolean;
  /** Por que não saiu — vai para a gaveta de execuções. */
  motivo?: string;
  /** Não saiu porque foi AGENDADA para este instante (ms). Não é falha. */
  agendadaPara?: number;
}

export const JOB_PESQUISA_AGENDADA = "PesquisaAgendada";

/** O que vai para a fila: a ação inteira, como estava ao agendar. */
export interface PesquisaAgendada {
  companyId: number;
  ticketId: number;
  tagId: number | null;
  automationId: number | null;
  acao: any;
  agendadaEm: number;
}

/** Um agendamento por card e automação: entrar e sair da coluna não duplica. */
export const idDoJobDaPesquisa = (
  companyId: number,
  ticketId: number,
  automationId: number | null
): string => `pesquisa:${companyId}:${ticketId}:${automationId || 0}`;

const dataCurta = (d: Date): string =>
  d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });

/**
 * Manda a pesquisa de satisfação da COLUNA: o template com os botões
 * "Excelente", "Boa" e "Pode melhorar", e grava a linha em
 * `SatisfactionSurveys` com a fotografia da ação.
 *
 * Por template, e não lista: a coluna é "Retirado" / "Entregue", e a janela de
 * 24h quase sempre já fechou. Quem lê o toque é o
 * `ResponderPesquisaDeSatisfacaoService`, ANTES do agente de IA e antes de
 * reabrir o atendimento — é o que faz a resposta funcionar com o agente
 * pausado ou o atendimento com a equipe (o buraco da pesquisa pelo prompt).
 *
 * Quando NÃO manda, e por quê:
 * - sem template ou sem link do Google: a ação está incompleta;
 * - grupo; canal que não é o oficial (é o único em que a resposta é lida);
 * - a mesma pessoa recebeu a pesquisa da coluna há menos de `naoRepetirDias`
 *   (um lead da MapCell recebeu duas vezes em 75 minutos, em 10/11).
 *
 * NUNCA lança: roda no meio da fila de ações.
 */
const EnviarPesquisaPorColunaService = async ({
  ticket,
  companyId,
  acao,
  automationId = null,
  tagId = null,
  daFila = false
}: Request): Promise<Resultado> => {
  try {
    if (!acao?.templateName) {
      return { enviada: false, motivo: "escolha o template da pesquisa" };
    }
    const config = configDaAcao(acao);
    if (!config.googleUrl) {
      return {
        enviada: false,
        motivo: "informe o link de avaliação do Google na ação"
      };
    }
    if (ticket.isGroup) return { enviada: false, motivo: "grupo" };

    const contact = ticket.contact;
    if (!contact?.id) return { enviada: false, motivo: "atendimento sem contato" };

    const whatsapp = ticket.whatsappId
      ? await Whatsapp.findOne({
          where: { id: ticket.whatsappId, companyId },
          attributes: ["id", "channel"]
        })
      : null;
    if (!whatsapp || whatsapp.channel !== "official") {
      return {
        enviada: false,
        motivo: "só sai pela conexão oficial do WhatsApp (é a única que lê o botão)"
      };
    }

    const agora = new Date();

    if (config.naoRepetirDias > 0) {
      const desde = new Date(
        agora.getTime() - config.naoRepetirDias * 24 * 60 * 60 * 1000
      );
      const anterior = await SatisfactionSurvey.findOne({
        where: {
          companyId,
          contactId: contact.id,
          origem: ORIGEM_COLUNA,
          sentAt: { [Op.gte]: desde }
        },
        order: [["sentAt", "DESC"]],
        attributes: ["id", "sentAt"]
      });
      if (anterior) {
        return {
          enviada: false,
          motivo: `o cliente já recebeu a pesquisa em ${dataCurta(
            anterior.sentAt
          )} (não repetir por ${config.naoRepetirDias} dias)`
        };
      }
    }

    /*
     * Dias depois (2026-12-02): as guardas acima rodam JÁ, para a ação
     * incompleta aparecer na gaveta na hora, e rodam DE NOVO na hora do envio
     * (o job chama este serviço com `daFila`).
     */
    const momento = daFila ? null : momentoDoEnvio(agora.getTime(), config);
    if (momento !== null) {
      const jobId = idDoJobDaPesquisa(companyId, ticket.id, automationId);
      const existente = await automacaoAdiadaQueue.getJob(jobId);
      if (existente) {
        return {
          enviada: false,
          motivo: "a pesquisa deste card já estava agendada"
        };
      }
      await automacaoAdiadaQueue.add(
        JOB_PESQUISA_AGENDADA,
        {
          companyId,
          ticketId: ticket.id,
          tagId: tagId ?? null,
          automationId: automationId || null,
          acao,
          agendadaEm: agora.getTime()
        } as PesquisaAgendada,
        {
          jobId,
          delay: Math.max(0, momento - agora.getTime()),
          removeOnComplete: true,
          removeOnFail: 500
        }
      );
      logger.info(
        `[pesquisa-coluna] ticket ${ticket.id}: pesquisa agendada para ${rotuloDoMomento(
          momento
        )} (empresa ${companyId})`
      );
      return { enviada: false, agendadaPara: momento };
    }

    await EnviarTemplatePeloCanal({
      ticket,
      templateName: acao.templateName,
      languageCode: acao.languageCode || "pt_BR",
      autor: AUTOR_SISTEMA
    });

    /*
     * Uma pesquisa em aberto por contato, como na pesquisa ao finalizar: duas
     * em aberto fariam o toque cair na pesquisa errada.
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
      userId: null,
      userName: null,
      sentAt: agora,
      expiresAt: new Date(agora.getTime() + VALIDADE_MS),
      origem: ORIGEM_COLUNA,
      escala: ESCALA_3,
      config: JSON.stringify(config),
      automationId: automationId || null
    } as any);

    logger.info(
      `[pesquisa-coluna] ticket ${ticket.id}: pesquisa enviada (template ${acao.templateName}, empresa ${companyId})`
    );
    return { enviada: true };
  } catch (err: any) {
    const motivo =
      err?.message || err?.response?.data?.error?.message || String(err);
    logger.warn(
      `[pesquisa-coluna] nao mandei a pesquisa do ticket ${ticket?.id}: ${motivo}`
    );
    return { enviada: false, motivo: `o template não saiu: ${motivo}` };
  }
};

export default EnviarPesquisaPorColunaService;
