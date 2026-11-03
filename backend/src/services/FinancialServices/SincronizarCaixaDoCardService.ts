import { Op } from "sequelize";
import FinancialEntry from "../../models/FinancialEntry";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import TicketValueHistory from "../../models/TicketValueHistory";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import { diaCivil } from "../../helpers/periodoDoRelatorio";
import {
  CAIXA_DO_CARD_DESDE,
  dataDoPagamento,
  vendasDoCard
} from "../../helpers/vendasDoCardNoCaixa";
import { logger } from "../../utils/logger";

interface Request {
  ticketId: number;
  companyId: number;
  /**
   * O card acabou de mudar de coluna. Com ele na coluna de fechamento, a venda
   * fechou AGORA — e entra no Caixa mesmo que o valor tenha sido lançado antes
   * desta regra existir (era orçamento, e virou venda hoje).
   */
  mudouDeColuna?: boolean;
}

/**
 * Leva as vendas do card do Kanban para o Caixa (2026-11-03). Uma receita por
 * venda (a primeira e cada venda nova), PAGA quando o card vai para a coluna
 * de fechamento e PENDENTE enquanto ele nunca foi. Paga não volta a pendente
 * se o card sair da coluna. Idempotente: chamado depois de lançar valor
 * e de toda troca de coluna, sempre deixa o Caixa igual ao card.
 *
 * - Valor e data acompanham o card (corrigir o valor corrige a receita).
 * - Venda que some do card (valor zerado) tira a receita do Caixa.
 * - Venda que veio de O.S. fica de fora: a O.S. já lança a receita dela.
 * - Venda anterior a esta regra não entra, a menos que o card feche agora.
 *
 * NUNCA lança: roda no meio de lançar valor e arrastar card.
 */
const SincronizarCaixaDoCardService = async ({
  ticketId,
  companyId,
  mudouDeColuna = false
}: Request): Promise<void> => {
  try {
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      include: [{ model: Contact, as: "contact", attributes: ["id", "name", "number"] }]
    });
    if (!ticket) return;

    const historico = (await TicketValueHistory.findAll({
      where: { ticketId, companyId },
      order: [["id", "ASC"]],
      raw: true
    })) as any[];

    const vendas = vendasDoCard(ticket as any, historico);
    const existentes = await FinancialEntry.findAll({
      where: { companyId, ticketId }
    });
    const naColuna = await cardNaColunaDeFechamento(ticketId, companyId);
    const hoje = diaCivil(Date.now());

    // A venda foi lançada depois desta regra? A primeira, pela linha que a
    // lançou (valor saindo de zero); as novas, pela própria linha.
    const lancadaDepois = (saleHistoryId: number | null): boolean => {
      if (saleHistoryId) {
        const h = historico.find(x => x.id === saleHistoryId);
        return !!h && new Date(h.createdAt) >= CAIXA_DO_CARD_DESDE;
      }
      return historico.some(
        h =>
          !h.isAdditionalSale &&
          (Number(h.previousValue) || 0) === 0 &&
          (Number(h.value) || 0) > 0 &&
          new Date(h.createdAt) >= CAIXA_DO_CARD_DESDE
      );
    };

    const nome = (ticket as any).contact?.name || (ticket as any).contact?.number || `card ${ticketId}`;
    const mantidas = new Set<number>();

    for (const venda of vendas) {
      const atual = existentes.find(
        e => (e.saleHistoryId ?? null) === venda.saleHistoryId
      );
      if (!atual && !lancadaDepois(venda.saleHistoryId) && !(mudouDeColuna && naColuna)) {
        continue;
      }

      const dataDaVenda = diaCivil(venda.data.getTime());
      const paidAt = dataDoPagamento({
        naColunaDeFechamento: naColuna,
        pagoEmAtual: atual?.paidAt || null,
        existe: !!atual,
        dataDaVenda,
        hoje
      });
      const dados = {
        amount: venda.valor,
        dueDate: dataDaVenda,
        paidAt
      };

      if (atual) {
        mantidas.add(atual.id);
        const mudou =
          Number(atual.amount) !== venda.valor ||
          atual.dueDate !== dataDaVenda ||
          (atual.paidAt || null) !== paidAt;
        if (mudou) await atual.update(dados);
      } else {
        const criada = await FinancialEntry.create({
          companyId,
          type: "receita",
          description: venda.saleHistoryId
            ? `Venda (cliente voltou) — ${nome}`
            : `Venda — ${nome}`,
          category: "Vendas",
          contactId: ticket.contactId || null,
          ticketId,
          saleHistoryId: venda.saleHistoryId,
          ...dados
        } as any);
        mantidas.add(criada.id);
      }
    }

    // Venda que deixou de existir no card (valor zerado, venda nova desfeita).
    const sobrando = existentes.filter(e => !mantidas.has(e.id));
    if (sobrando.length) {
      await FinancialEntry.destroy({
        where: { companyId, id: { [Op.in]: sobrando.map(e => e.id) } }
      });
    }
  } catch (err) {
    logger.error(`[caixa-do-card] falha ao levar a venda do card ${ticketId} ao Caixa: ${err}`);
  }
};

export default SincronizarCaixaDoCardService;
