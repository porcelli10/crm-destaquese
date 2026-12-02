import KanbanAutomation from "../../models/KanbanAutomation";
import TicketTag from "../../models/TicketTag";
import ShowTicketService from "../TicketServices/ShowTicketService";
import { rotuloDoMomento } from "../../helpers/pesquisaPorColuna";
import EnviarPesquisaPorColunaService, {
  PesquisaAgendada
} from "./EnviarPesquisaPorColunaService";
import { logger } from "../../utils/logger";

/**
 * A pesquisa da coluna que foi agendada para N dias depois (2026-12-02,
 * `atrasoDias` na ação). Chamado pelo processador da fila de adiadas.
 *
 * Na hora de enviar, confere de novo o que pode ter mudado em um dia:
 * - a automação foi apagada ou desligada → quem desligou quis parar;
 * - o card saiu da coluna que disparou (voltou para "O.S. aberta", o aparelho
 *   voltou) → a pesquisa da entrega falaria de um passo que não vale mais;
 * - e as guardas do envio (canal oficial, não repetir por N dias), que rodam
 *   dentro do `EnviarPesquisaPorColunaService`.
 *
 * A ação usada é a fotografia de quando agendou, como a pesquisa já grava a
 * dela em `config`: mudar o texto hoje não muda o que foi prometido ontem.
 *
 * NUNCA lança: um job que estoura não pode derrubar os dos outros cards.
 */
const EnviarPesquisaAgendadaService = async (
  job: PesquisaAgendada
): Promise<void> => {
  const { companyId, ticketId, tagId, automationId, acao } = job;
  try {
    if (automationId) {
      const auto = await KanbanAutomation.findOne({
        where: { id: automationId, companyId },
        attributes: ["id", "active"]
      });
      if (!auto || !auto.active) {
        logger.info(
          `[pesquisa-coluna] agendada do ticket ${ticketId} não sai: automação ${automationId} apagada ou desligada`
        );
        return;
      }
    }

    if (tagId) {
      const naColuna = await TicketTag.findOne({ where: { ticketId, tagId } });
      if (!naColuna) {
        logger.info(
          `[pesquisa-coluna] agendada do ticket ${ticketId} não sai: o card saiu da coluna ${tagId}`
        );
        return;
      }
    }

    const ticket = await ShowTicketService(ticketId, companyId);
    const r = await EnviarPesquisaPorColunaService({
      ticket,
      companyId,
      acao,
      automationId,
      tagId,
      daFila: true
    });

    logger.info(
      `[pesquisa-coluna] agendada em ${rotuloDoMomento(job.agendadaEm)} do ticket ${ticketId}: ${
        r.enviada ? "enviada" : `não saiu (${r.motivo})`
      } (empresa ${companyId})`
    );
  } catch (err: any) {
    logger.warn(
      `[pesquisa-coluna] agendada do ticket ${ticketId} falhou: ${err?.message || err}`
    );
  }
};

export default EnviarPesquisaAgendadaService;
