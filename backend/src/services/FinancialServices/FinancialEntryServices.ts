import { Op, WhereOptions, fn, col, literal } from "sequelize";
import * as Yup from "yup";

import AppError from "../../errors/AppError";
import FinancialEntry from "../../models/FinancialEntry";
import ServiceOrder from "../../models/ServiceOrder";
import Contact from "../../models/Contact";
import User from "../../models/User";

export const TIPOS = ["receita", "despesa"];

const CAMPOS_GRAVAVEIS = [
  "type",
  "description",
  "category",
  "amount",
  "dueDate",
  "paidAt",
  "paymentMethod",
  "notes",
  "contactId",
  "serviceOrderId"
];

const schema = Yup.object().shape({
  description: Yup.string().required("ERR_FINANCIAL_DESCRIPTION_REQUIRED").min(2),
  type: Yup.string().oneOf(TIPOS, "ERR_INVALID_FINANCIAL_TYPE").required()
});

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const limpar = (data: any): any => {
  const payload: any = {};
  CAMPOS_GRAVAVEIS.forEach(campo => {
    if (data[campo] !== undefined) payload[campo] = data[campo];
  });

  if (payload.amount !== undefined) {
    /*
     * O valor é sempre POSITIVO; quem dá o sinal é o `type`. Aceitar negativo
     * deixaria uma despesa de -50 somar como receita no fluxo de caixa.
     */
    payload.amount = Math.abs(numero(payload.amount));
  }

  ["dueDate", "paidAt", "category", "paymentMethod", "contactId"].forEach(campo => {
    if (payload[campo] === "") payload[campo] = null;
  });

  return payload;
};

export const createEntry = async (
  data: any,
  companyId: number,
  userId?: number
): Promise<FinancialEntry> => {
  try {
    await schema.validate(data);
  } catch (err: any) {
    throw new AppError(err.message);
  }

  return FinancialEntry.create({
    ...limpar(data),
    companyId,
    userId: userId || null
  } as any);
};

export const updateEntry = async (
  id: string | number,
  data: any,
  companyId: number
): Promise<FinancialEntry> => {
  const entry = await FinancialEntry.findOne({ where: { id, companyId } });

  if (!entry) throw new AppError("ERR_NO_FINANCIAL_ENTRY_FOUND", 404);

  await entry.update(limpar(data));

  return entry.reload();
};

export const deleteEntry = async (
  id: string | number,
  companyId: number
): Promise<void> => {
  const entry = await FinancialEntry.findOne({ where: { id, companyId } });

  if (!entry) throw new AppError("ERR_NO_FINANCIAL_ENTRY_FOUND", 404);

  await entry.destroy();
};

/**
 * Marca como pago (ou desfaz).
 *
 * Nunca mexe no `dueDate`: vencimento é promessa, pagamento é fato, e a
 * diferença entre os dois é o que responde "quanto está atrasado". Desfazer é
 * possível de propósito — marcar pago por engano acontece, e a alternativa
 * seria apagar o lançamento e perder o histórico.
 */
export const settleEntry = async (
  id: string | number,
  companyId: number,
  paidAt: string | null,
  paymentMethod?: string
): Promise<FinancialEntry> => {
  const entry = await FinancialEntry.findOne({ where: { id, companyId } });

  if (!entry) throw new AppError("ERR_NO_FINANCIAL_ENTRY_FOUND", 404);

  await entry.update({
    paidAt: paidAt || null,
    ...(paymentMethod !== undefined ? { paymentMethod } : {})
  });

  return entry.reload();
};

export interface FiltroFinanceiro {
  companyId: number;
  type?: string;
  /** "pago" | "aberto" | "vencido" */
  situation?: string;
  category?: string;
  searchParam?: string;
  dateFrom?: string;
  dateTo?: string;
}

const hojeISO = (): string => new Date().toISOString().slice(0, 10);

/**
 * O filtro tem UMA implementação: a listagem e o resumo precisam concordar.
 * Um resumo que não bate com a lista embaixo dele é pior do que não ter
 * resumo — a mesma regra dos Relatórios e das O.S.
 */
export const buildFinancialWhere = ({
  companyId,
  type,
  situation,
  category,
  searchParam,
  dateFrom,
  dateTo
}: FiltroFinanceiro): WhereOptions => {
  const where: any = { companyId };

  if (type && TIPOS.includes(type)) where.type = type;
  if (category) where.category = category;

  if (situation === "pago") {
    where.paidAt = { [Op.ne]: null };
  } else if (situation === "aberto") {
    where.paidAt = null;
  } else if (situation === "vencido") {
    // Vencido é em aberto E com vencimento no passado. Sem o `paidAt: null`,
    // tudo que foi pago com atraso apareceria como vencido para sempre.
    where.paidAt = null;
    where.dueDate = { [Op.lt]: hojeISO() };
  }

  /*
   * O período corta pelo VENCIMENTO, não pelo pagamento nem pela criação. É a
   * data que o lojista tem em mente quando pergunta "o que vence este mês".
   */
  if (dateFrom || dateTo) {
    const faixa: any = where.dueDate || {};
    if (dateFrom) faixa[Op.gte] = dateFrom;
    if (dateTo) faixa[Op.lte] = dateTo;
    where.dueDate = faixa;
  }

  if (searchParam) {
    const termo = `%${String(searchParam).toLowerCase().trim()}%`;
    where[Op.or] = [
      { description: { [Op.iLike]: termo } },
      { category: { [Op.iLike]: termo } },
      { notes: { [Op.iLike]: termo } }
    ];
  }

  return where;
};

export const listEntries = async (
  filtro: FiltroFinanceiro & {
    pageNumber?: string | number;
    pageSize?: string | number;
  }
) => {
  const where = buildFinancialWhere(filtro);

  /*
   * A tela escolhe 30/50/100 por página. Teto de 100 porque o número vem da
   * query string: sem teto, `pageSize=999999` montaria o caixa inteiro num
   * JSON só. Mesma régua da listagem do Estoque.
   */
  const pedido = Number(filtro.pageSize);
  const limit =
    Number.isFinite(pedido) && pedido >= 1 ? Math.min(Math.floor(pedido), 100) : 30;
  const pagina = Math.max(1, Math.floor(Number(filtro.pageNumber) || 1));
  const offset = limit * (pagina - 1);

  const { count, rows: entries } = await FinancialEntry.findAndCountAll({
    where,
    limit,
    offset,
    // Em aberto primeiro, e dentro disso o que vence antes.
    order: [
      ["paidAt", "ASC NULLS FIRST"] as any,
      ["dueDate", "ASC"],
      ["id", "DESC"]
    ],
    include: [
      { model: ServiceOrder, attributes: ["id", "number"] },
      /*
       * `number` e `email` entram aqui porque a lista de Cobranças mostra por
       * onde dá para alcançar cada cliente — sem e-mail cadastrado o canal de
       * e-mail responde "contato sem e-mail", e é melhor a pessoa ver isso na
       * lista do que descobrir no erro depois de clicar em Cobrar.
       *
       * São 30 linhas por página, então não é o caso do "campo a mais em
       * consulta paginada é peso sem uso" — aqui os dois são lidos na tela.
       */
      { model: Contact, attributes: ["id", "name", "number", "email"] },
      { model: User, attributes: ["id", "name"] }
    ]
  });

  // `pageSize` volta porque o que valeu pode não ser o que foi pedido.
  return {
    entries,
    count,
    pageSize: limit,
    hasMore: count > offset + entries.length
  };
};

/**
 * O resumo do período: a receber, a pagar, já recebido, já pago e o saldo.
 *
 * Usa o MESMO `buildFinancialWhere` da lista, sem a situação — os quatro
 * números são recortes da mesma consulta, e calcular cada um com um filtro
 * próprio é como as somas passam a não fechar.
 */
export const summary = async (filtro: FiltroFinanceiro) => {
  const where = buildFinancialWhere({ ...filtro, situation: undefined });

  const linhas: any[] = await FinancialEntry.findAll({
    where,
    attributes: [
      "type",
      [literal(`CASE WHEN "paidAt" IS NULL THEN 'aberto' ELSE 'pago' END`), "situacao"],
      [fn("SUM", col("amount")), "total"],
      [fn("COUNT", col("id")), "quantidade"]
    ],
    group: ["type", literal(`CASE WHEN "paidAt" IS NULL THEN 'aberto' ELSE 'pago' END`) as any],
    raw: true
  });

  const busca = (type: string, situacao: string) =>
    numero(
      linhas.find((l: any) => l.type === type && l.situacao === situacao)?.total
    );

  const aReceber = busca("receita", "aberto");
  const recebido = busca("receita", "pago");
  const aPagar = busca("despesa", "aberto");
  const pago = busca("despesa", "pago");

  return {
    aReceber,
    recebido,
    aPagar,
    pago,
    // Caixa do período: o que ENTROU menos o que SAIU de verdade. Previsão é
    // outra coisa, e misturar as duas faz o lojista achar que tem dinheiro
    // que ainda não recebeu.
    saldoRealizado: recebido - pago,
    saldoPrevisto: recebido + aReceber - pago - aPagar
  };
};
