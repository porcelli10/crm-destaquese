/*
 * Venda do Kanban no Caixa (2026-11-03, pedido do Fabio): cada venda do card
 * vira uma receita — PAGA com o card na coluna de fechamento, PENDENTE fora
 * dela. Regras puras; quem lê o banco e grava é `SincronizarCaixaDoCardService`.
 */

/**
 * O deploy desta regra. Venda lançada antes dele nunca foi para o Caixa, e
 * mexer no card não a leva agora — encheria o Caixa de receitas de meses
 * passados, com os fechamentos de caixa já feitos sem elas.
 */
export const CAIXA_DO_CARD_DESDE = new Date("2026-11-03T17:00:00Z");

export interface LinhaDeHistorico {
  id: number;
  value: number;
  previousValue: number | null;
  valueDate: Date;
  isAdditionalSale: boolean;
  serviceOrderId: number | null;
  createdAt: Date;
}

export interface VendaDoCard {
  /** nulo = a primeira venda do card; senão, a linha da venda nova */
  saleHistoryId: number | null;
  valor: number;
  data: Date;
}

const centavos = (v: number): number => Math.round(v * 100) / 100;

/**
 * As vendas do card, separadas: a primeira (o total menos as vendas novas) e
 * cada venda nova, com a data dela.
 *
 * Venda que veio de uma O.S. fica de FORA: a O.S. concluída já lança a receita
 * dela no Caixa (`CreateReceivableFromServiceOrderService`), e as duas
 * contariam o mesmo dinheiro duas vezes.
 */
export const vendasDoCard = (
  ticket: { value: number | null; valueAt: Date | null },
  historico: LinhaDeHistorico[]
): VendaDoCard[] => {
  const total = Number(ticket.value) || 0;
  if (total <= 0) return [];

  const novas = historico.filter(h => h.isAdditionalSale);
  const valorDa = (h: LinhaDeHistorico) =>
    centavos((Number(h.value) || 0) - (Number(h.previousValue) || 0));

  const vendas: VendaDoCard[] = [];

  // A primeira venda vem da O.S. quando a linha que a lançou (não é venda
  // nova) tem `serviceOrderId`.
  const primeiraDaOs = historico.some(h => !h.isAdditionalSale && h.serviceOrderId);
  const primeira = centavos(total - novas.reduce((acc, h) => acc + valorDa(h), 0));
  if (primeira > 0 && !primeiraDaOs) {
    vendas.push({
      saleHistoryId: null,
      valor: primeira,
      data: ticket.valueAt ? new Date(ticket.valueAt) : new Date()
    });
  }

  for (const h of novas) {
    const valor = valorDa(h);
    if (valor <= 0 || h.serviceOrderId) continue;
    vendas.push({ saleHistoryId: h.id, valor, data: new Date(h.valueDate) });
  }
  return vendas;
};

/**
 * Quando a receita fica paga, e com que data.
 *
 * - Já estava paga: CONTINUA paga, com a mesma data, mesmo que o card saia da
 *   coluna de fechamento (2026-11-03, correção do Fabio): ir para o fechamento
 *   quer dizer que a venda fechou, e o card sai de lá para seguir com outra
 *   venda — que entra como venda nova, numa receita própria.
 * - Nunca foi paga e o card está fora da coluna de fechamento: pendente.
 * - Nasce já paga (o valor foi lançado com o card na coluna): a data da VENDA.
 * - Era pendente e o card chegou à coluna agora: HOJE — é o dia em que a venda
 *   fechou, e é nele que o fechamento do caixa deve contá-la.
 */
export const dataDoPagamento = ({
  naColunaDeFechamento,
  pagoEmAtual,
  existe,
  dataDaVenda,
  hoje
}: {
  naColunaDeFechamento: boolean;
  pagoEmAtual: string | null;
  existe: boolean;
  dataDaVenda: string;
  hoje: string;
}): string | null => {
  if (pagoEmAtual) return pagoEmAtual;
  if (!naColunaDeFechamento) return null;
  return existe ? hoje : dataDaVenda;
};
