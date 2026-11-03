import { Op, fn, col } from "sequelize";
import AppError from "../../errors/AppError";
import CashClosing from "../../models/CashClosing";
import FinancialEntry from "../../models/FinancialEntry";
import Setting from "../../models/Setting";
import User from "../../models/User";
import {
  CHAVE_IMPOSTO_DO_CAIXA,
  CHAVE_TAXA_DO_CARTAO,
  DIA_VALIDO,
  MES_VALIDO,
  calcularFechamento,
  ehCartao,
  lerEntradaDoFechamento,
  percentual
} from "../../helpers/fechamentoDeCaixa";

/*
 * Fechamento do caixa do dia (2026-11-03). Ver `helpers/fechamentoDeCaixa`.
 *
 * O que o sistema SUGERE sai do próprio Caixa: receitas e despesas com
 * `paidAt` naquele dia (o dinheiro que de fato entrou e saiu, não o que
 * venceu). Quem fecha confere e corrige; o que o Caixa tinha fica guardado ao
 * lado, para a diferença aparecer depois.
 */

const centavos = (v: number): number => Math.round(v * 100) / 100;
const num = (v: unknown): number => Number(v) || 0;

export interface PadroesDoCaixa {
  impostoPct: number;
  taxaCartaoPct: number;
}

export const lerPadroes = async (companyId: number): Promise<PadroesDoCaixa> => {
  const linhas = await Setting.findAll({
    where: { companyId, key: { [Op.in]: [CHAVE_IMPOSTO_DO_CAIXA, CHAVE_TAXA_DO_CARTAO] } }
  });
  const valor = (chave: string) =>
    percentual(linhas.find(l => l.key === chave)?.value) ?? 0;
  return {
    impostoPct: valor(CHAVE_IMPOSTO_DO_CAIXA),
    taxaCartaoPct: valor(CHAVE_TAXA_DO_CARTAO)
  };
};

export const salvarPadroes = async (
  companyId: number,
  corpo: any
): Promise<PadroesDoCaixa> => {
  const impostoPct = percentual(corpo?.impostoPct ?? 0);
  const taxaCartaoPct = percentual(corpo?.taxaCartaoPct ?? 0);
  if (impostoPct === null || taxaCartaoPct === null) {
    throw new AppError("Os percentuais devem estar entre 0 e 100.", 400);
  }
  for (const [key, value] of [
    [CHAVE_IMPOSTO_DO_CAIXA, impostoPct],
    [CHAVE_TAXA_DO_CARTAO, taxaCartaoPct]
  ] as [string, number][]) {
    const [linha] = await Setting.findOrCreate({
      where: { companyId, key },
      defaults: { companyId, key, value: String(value) } as any
    });
    if (linha.value !== String(value)) await linha.update({ value: String(value) });
  }
  return { impostoPct, taxaCartaoPct };
};

/** O que o Caixa tem lançado como pago naquele dia. */
export const movimentoDoDia = async (companyId: number, dia: string) => {
  const linhas = await FinancialEntry.findAll({
    where: { companyId, paidAt: dia },
    attributes: ["type", "paymentMethod", [fn("sum", col("amount")), "total"]],
    group: ["type", "paymentMethod"],
    raw: true
  });

  let entradas = 0;
  let cartao = 0;
  let despesas = 0;
  const porForma: Record<string, number> = {};
  for (const l of linhas as any[]) {
    const total = num(l.total);
    if (l.type === "receita") {
      entradas += total;
      if (ehCartao(l.paymentMethod)) cartao += total;
      const forma = (l.paymentMethod || "").trim() || "Sem forma de pagamento";
      porForma[forma] = centavos((porForma[forma] || 0) + total);
    } else if (l.type === "despesa") {
      despesas += total;
    }
  }
  return {
    entradas: centavos(entradas),
    cartao: centavos(cartao),
    despesas: centavos(despesas),
    porForma: Object.entries(porForma)
      .map(([forma, total]) => ({ forma, total, cartao: ehCartao(forma) }))
      .sort((a, b) => b.total - a.total)
  };
};

const paraTela = (c: CashClosing | null) =>
  c
    ? {
        id: c.id,
        date: c.date,
        entradas: num(c.entradas),
        cartao: num(c.cartao),
        impostoPct: num(c.impostoPct),
        taxaCartaoPct: num(c.taxaCartaoPct),
        imposto: num(c.imposto),
        taxaCartao: num(c.taxaCartao),
        despesas: num(c.despesas),
        sobrou: num(c.sobrou),
        systemEntradas: c.systemEntradas === null ? null : num(c.systemEntradas),
        systemCartao: c.systemCartao === null ? null : num(c.systemCartao),
        systemDespesas: c.systemDespesas === null ? null : num(c.systemDespesas),
        notes: c.notes,
        user: c.user ? { id: c.user.id, name: c.user.name } : null,
        updatedAt: c.updatedAt
      }
    : null;

/** Tudo que a tela precisa para fechar um dia: o movimento, os padrões e o fechamento já gravado. */
export const previaDoDia = async (companyId: number, dia: string) => {
  if (!DIA_VALIDO.test(dia || "")) throw new AppError("Informe o dia no formato AAAA-MM-DD.", 400);
  const [movimento, padroes, fechamento] = await Promise.all([
    movimentoDoDia(companyId, dia),
    lerPadroes(companyId),
    CashClosing.findOne({
      where: { companyId, date: dia },
      include: [{ model: User, attributes: ["id", "name"] }]
    })
  ]);
  return { date: dia, movimento, padroes, fechamento: paraTela(fechamento) };
};

/**
 * Fecha (ou refecha) o dia. Um fechamento por dia: fechar de novo SUBSTITUI,
 * com o nome de quem fechou por último — corrigir um fechamento é caso normal
 * (um recebimento lançado depois). A conta é refeita aqui, nunca aceita da
 * tela.
 */
export const fecharDia = async (
  companyId: number,
  userId: number | null,
  corpo: any
) => {
  const dia = String(corpo?.date || "");
  if (!DIA_VALIDO.test(dia)) throw new AppError("Informe o dia no formato AAAA-MM-DD.", 400);

  const { entrada, erros } = lerEntradaDoFechamento(corpo);
  if (!entrada) throw new AppError(erros.join(" "), 400);

  const r = calcularFechamento(entrada);
  const movimento = await movimentoDoDia(companyId, dia);
  const notes = corpo?.notes ? String(corpo.notes).slice(0, 2000) : null;

  const dados = {
    companyId,
    date: dia,
    ...r,
    systemEntradas: movimento.entradas,
    systemCartao: movimento.cartao,
    systemDespesas: movimento.despesas,
    notes,
    userId
  };

  const existente = await CashClosing.findOne({ where: { companyId, date: dia } });
  if (existente) await existente.update(dados);
  else await CashClosing.create(dados as any);

  const gravado = await CashClosing.findOne({
    where: { companyId, date: dia },
    include: [{ model: User, attributes: ["id", "name"] }]
  });
  return paraTela(gravado);
};

/** Os fechamentos do mês e o total, para o histórico. */
export const fechamentosDoMes = async (companyId: number, mes: string) => {
  if (!MES_VALIDO.test(mes || "")) throw new AppError("Informe o mês no formato AAAA-MM.", 400);
  const [a, m] = mes.split("-").map(Number);
  const fim = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  const linhas = await CashClosing.findAll({
    where: { companyId, date: { [Op.between]: [`${mes}-01`, fim] } as any },
    include: [{ model: User, attributes: ["id", "name"] }],
    order: [["date", "DESC"]]
  });
  const fechamentos = linhas.map(paraTela);
  const soma = (campo: string) =>
    centavos(fechamentos.reduce((acc: number, f: any) => acc + f[campo], 0));
  return {
    mes,
    fechamentos,
    total: {
      dias: fechamentos.length,
      entradas: soma("entradas"),
      imposto: soma("imposto"),
      taxaCartao: soma("taxaCartao"),
      despesas: soma("despesas"),
      sobrou: soma("sobrou")
    }
  };
};

/** Apagar um fechamento é admin: some o registro de quem fechou o dia. */
export const apagarFechamento = async (companyId: number, id: number) => {
  const linha = await CashClosing.findOne({ where: { id, companyId } });
  if (!linha) throw new AppError("Fechamento não encontrado.", 404);
  await linha.destroy();
};
