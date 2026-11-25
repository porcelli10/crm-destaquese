import { Op } from "sequelize";

import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import Product from "../../models/Product";
import User from "../../models/User";
import UsedDevice from "../../models/UsedDevice";
import UsedDeviceCost from "../../models/UsedDeviceCost";
import { STATUS_COM_SERVICO_ENTREGUE } from "../ServiceOrderServices/serviceOrderStatus";
import {
  numeroDoAparelho,
  resultadoDaVenda,
  rotuloDoAparelho
} from "../../helpers/aparelhoUsado";

interface Request {
  companyId: number;
  dateFrom?: string;
  dateTo?: string;
  technicianId?: string | number;
}

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Margem por O.S. concluída: quanto entrou, quanto a peça custou, o que sobrou.
 *
 * ## O custo sai do produto, e por isso a margem é PARCIAL
 *
 * Só item com `productId` tem custo conhecido. Item de texto livre — que hoje
 * é a totalidade do que existe em produção — entra na receita e não entra no
 * custo, o que INFLA a margem.
 *
 * Mentir por omissão aqui seria fácil e caro: o lojista tomaria decisão de
 * preço em cima de um lucro que não existe. Por isso o retorno traz
 * `itensSemCusto` por O.S. e `cobertura` no total — quem lê sabe de quanto do
 * orçamento o sistema realmente conhece o custo.
 *
 * ## `avgCost` primeiro, `costPrice` como reserva
 *
 * O médio é o que a peça custou de verdade nas compras. Sem compra registrada
 * ele é zero, e aí vale o custo que o lojista digitou no cadastro.
 */
/**
 * Aparelhos usados vendidos no período: preço de venda menos o custo TOTAL do
 * ativo (valor pago ao vendedor + peças e serviços aplicados nele). Aqui não
 * há lacuna de custo como nas O.S.: o valor pago é obrigatório na compra.
 *
 * O filtro de técnico não se aplica — aparelho não tem técnico.
 */
const margemDosAparelhos = async (companyId: number, faixa: any) => {
  const vendidos = await UsedDevice.findAll({
    where: {
      companyId,
      status: "vendido",
      ...(faixa ? { soldAt: faixa } : {})
    },
    include: [
      { model: UsedDeviceCost, as: "costs", attributes: ["totalCost"] },
      { model: User, as: "soldBy", attributes: ["id", "name"] }
    ],
    order: [["soldAt", "DESC"]]
  });

  const linhas = vendidos.map(a => {
    const r = resultadoDaVenda(a.salePrice, a.purchasePrice, a.costs || []);
    return {
      id: a.id,
      number: a.number,
      numero: numeroDoAparelho(a.number),
      rotulo: rotuloDoAparelho(a),
      imei1: a.imei1,
      buyerName: a.buyerName,
      soldAt: a.soldAt,
      soldBy: a.soldBy ? a.soldBy.name : null,
      compra: numero(a.purchasePrice),
      custosExtras: Math.round((r.custo - numero(a.purchasePrice)) * 100) / 100,
      ...r
    };
  });

  const soma = (campo: "receita" | "custo" | "lucro") =>
    Math.round(linhas.reduce((s, l) => s + l[campo], 0) * 100) / 100;

  const receita = soma("receita");
  const lucro = soma("lucro");

  return {
    linhas,
    totais: {
      aparelhos: linhas.length,
      receita,
      custo: soma("custo"),
      lucro,
      margem: receita > 0 ? Math.round((lucro / receita) * 10000) / 100 : null
    }
  };
};

const MarginReportService = async ({
  companyId,
  dateFrom,
  dateTo,
  technicianId
}: Request) => {
  /*
   * `garantia` entra: ela vem DEPOIS de concluído — o serviço foi feito e
   * cobrado (a receita está no Caixa). Antes, mover a O.S. para garantia a
   * tirava da Margem (Oficial TI, 2 O.S. / R$ 900 em nov/2026).
   */
  const where: any = { companyId, status: { [Op.in]: STATUS_COM_SERVICO_ENTREGUE } };

  if (technicianId) where.technicianId = technicianId;

  let faixa: any = null;
  if (dateFrom || dateTo) {
    faixa = {};
    if (dateFrom) faixa[Op.gte] = new Date(`${dateFrom}T00:00:00`);
    if (dateTo) faixa[Op.lte] = new Date(`${dateTo}T23:59:59`);
    // Pelo fechamento: a margem pertence ao mês em que o serviço terminou.
    where.closedAt = faixa;
  }

  const ordens = await ServiceOrder.findAll({
    where,
    order: [["closedAt", "DESC"]],
    include: [
      { model: ServiceOrderItem, as: "items", include: [{ model: Product }] },
      { model: User, as: "technician", attributes: ["id", "name"] }
    ]
  });

  const linhas = ordens.map(os => {
    const itens = os.items || [];

    const receita = numero(os.totalValue);

    let custo = 0;
    let itensSemCusto = 0;

    itens.forEach(item => {
      const produto = item.product;
      const unitario = produto
        ? numero(produto.avgCost) || numero(produto.costPrice)
        : 0;

      if (!produto || unitario === 0) {
        // Serviço não tem custo de peça — não conta como lacuna.
        const tipo = item.type || produto?.type || "servico";
        if (tipo !== "servico") itensSemCusto += 1;
        return;
      }

      custo += numero(item.quantity) * unitario;
    });

    custo = Math.round(custo * 100) / 100;

    /*
     * Lucro = receita menos o custo das PECAS. Nao entra mao de obra, aluguel
     * nem energia: este relatorio responde "esse conserto pagou a peca?", nao
     * "a loja deu lucro no mes" — para isso existe o Caixa.
     */
    const lucro = Math.round((receita - custo) * 100) / 100;

    return {
      id: os.id,
      number: os.number,
      customerName: os.customerName,
      closedAt: os.closedAt,
      technician: os.technician ? os.technician.name : null,
      receita,
      custo,
      lucro,
      margem: receita > 0 ? Math.round((lucro / receita) * 10000) / 100 : null,
      itensSemCusto
    };
  });

  const soma = (campo: "receita" | "custo" | "lucro") =>
    Math.round(linhas.reduce((s, l) => s + l[campo], 0) * 100) / 100;

  const receita = soma("receita");
  const lucro = soma("lucro");

  const comLacuna = linhas.filter(l => l.itensSemCusto > 0).length;

  const aparelhos = await margemDosAparelhos(companyId, faixa);

  /*
   * Rede: O.S. entregue SEM data de saída não cai em período nenhum. O
   * UpdateServiceOrderService passou a carimbar a data (2026-11-25), mas se
   * outro caminho deixar de preenchê-la, a tela diz quantas ficaram de fora
   * em vez de mostrar uma receita menor calada.
   */
  const semDataDeSaida = faixa
    ? await ServiceOrder.count({
        where: {
          companyId,
          status: { [Op.in]: STATUS_COM_SERVICO_ENTREGUE },
          closedAt: null,
          ...(technicianId ? { technicianId } : {})
        }
      })
    : 0;

  return {
    linhas,
    aparelhos,
    totais: {
      ordens: linhas.length,
      receita,
      custo: soma("custo"),
      lucro,
      margem: receita > 0 ? Math.round((lucro / receita) * 10000) / 100 : null,
      /**
       * Quantas O.S. têm custo conhecido de TODAS as peças. Abaixo de 100% a
       * margem está superestimada, e a tela precisa dizer isso.
       */
      cobertura:
        linhas.length > 0
          ? Math.round(((linhas.length - comLacuna) / linhas.length) * 10000) / 100
          : null,
      ordensComItemSemCusto: comLacuna,
      ordensSemDataDeSaida: semDataDeSaida
    }
  };
};

export default MarginReportService;
