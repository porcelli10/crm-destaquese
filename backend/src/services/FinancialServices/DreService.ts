import { Op, fn, col, literal } from "sequelize";

import FinancialEntry from "../../models/FinancialEntry";

interface Request {
  companyId: number;
  dateFrom: string;
  dateTo: string;
  /** "caixa" (o que entrou/saiu) ou "competencia" (o que venceu). */
  regime?: string;
}

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

const arredondar = (v: number) => Math.round(v * 100) / 100;

/**
 * Desloca um período para trás com a MESMA duração, para comparar.
 *
 * Não é "o mês anterior": um filtro de 10 dias compara com os 10 dias
 * anteriores, e não com um mês inteiro. Comparar durações diferentes produz
 * uma variação que não significa nada.
 */
const periodoAnterior = (dateFrom: string, dateTo: string) => {
  const de = new Date(`${dateFrom}T00:00:00`);
  const ate = new Date(`${dateTo}T00:00:00`);
  const dias = Math.max(1, Math.round((ate.getTime() - de.getTime()) / 86400000) + 1);

  const anteriorAte = new Date(de);
  anteriorAte.setDate(anteriorAte.getDate() - 1);

  const anteriorDe = new Date(anteriorAte);
  anteriorDe.setDate(anteriorDe.getDate() - (dias - 1));

  const iso = (d: Date) => d.toISOString().slice(0, 10);

  return { de: iso(anteriorDe), ate: iso(anteriorAte) };
};

const agrupar = async (
  companyId: number,
  campo: "dueDate" | "paidAt",
  de: string,
  ate: string
) => {
  const where: any = {
    companyId,
    [campo]: { [Op.gte]: de, [Op.lte]: ate }
  };

  const linhas: any[] = await FinancialEntry.findAll({
    where,
    attributes: [
      "type",
      [literal(`COALESCE(NULLIF(category, ''), 'Sem categoria')`), "categoria"],
      [fn("SUM", col("amount")), "total"],
      [fn("COUNT", col("id")), "quantidade"]
    ],
    group: [
      "type",
      literal(`COALESCE(NULLIF(category, ''), 'Sem categoria')`) as any
    ],
    raw: true
  });

  return linhas.map(l => ({
    type: l.type,
    categoria: l.categoria,
    total: numero(l.total),
    quantidade: Number(l.quantidade) || 0
  }));
};

/**
 * DRE simplificado: receitas e despesas por categoria, com comparação.
 *
 * ## Regime de caixa é o padrão, e a escolha aparece na tela
 *
 * - **Caixa** — corta por `paidAt`: o que efetivamente entrou e saiu. É o
 *   dinheiro que passou pela mão do lojista.
 * - **Competência** — corta por `dueDate`: o que venceu no período, pago ou
 *   não.
 *
 * Os dois números são legítimos e quase nunca iguais. Mostrar um só, sem dizer
 * qual, é como o relatório passa a "não bater" com o que a pessoa esperava —
 * então o regime é explícito e escolhido por quem lê.
 *
 * Não há DRE contábil aqui (CMV, deduções, impostos, depreciação): isso exige
 * plano de contas e regime tributário, que o sistema não tem. Este relatório
 * responde "para onde foi o dinheiro no período" — e é honesto sobre isso.
 */
const DreService = async ({
  companyId,
  dateFrom,
  dateTo,
  regime = "caixa"
}: Request) => {
  const campo: "dueDate" | "paidAt" = regime === "competencia" ? "dueDate" : "paidAt";

  const anterior = periodoAnterior(dateFrom, dateTo);

  const [atual, passado] = await Promise.all([
    agrupar(companyId, campo, dateFrom, dateTo),
    agrupar(companyId, campo, anterior.de, anterior.ate)
  ]);

  const somar = (linhas: any[], type: string) =>
    arredondar(
      linhas.filter(l => l.type === type).reduce((s, l) => s + l.total, 0)
    );

  const receitas = atual.filter(l => l.type === "receita");
  const despesas = atual.filter(l => l.type === "despesa");

  const totalReceitas = somar(atual, "receita");
  const totalDespesas = somar(atual, "despesa");
  const resultado = arredondar(totalReceitas - totalDespesas);

  const receitasAnterior = somar(passado, "receita");
  const despesasAnterior = somar(passado, "despesa");
  const resultadoAnterior = arredondar(receitasAnterior - despesasAnterior);

  /*
   * Variação percentual só existe com base diferente de zero. Sem esta guarda,
   * um mês que saiu de R$ 0 para R$ 500 mostraria "Infinity%" — e um que saiu
   * de 0 para 0 mostraria "NaN%".
   */
  const variacao = (agora: number, antes: number): number | null =>
    antes === 0 ? null : arredondar(((agora - antes) / Math.abs(antes)) * 100);

  const porCategoria = (linhas: any[]) =>
    linhas
      .map(l => ({
        categoria: l.categoria,
        total: arredondar(l.total),
        quantidade: l.quantidade,
        // Peso da categoria dentro do próprio grupo (receita ou despesa).
        participacao:
          l.type === "receita"
            ? totalReceitas > 0
              ? arredondar((l.total / totalReceitas) * 100)
              : null
            : totalDespesas > 0
            ? arredondar((l.total / totalDespesas) * 100)
            : null
      }))
      .sort((a, b) => b.total - a.total);

  return {
    regime: campo === "paidAt" ? "caixa" : "competencia",
    periodo: { de: dateFrom, ate: dateTo },
    periodoAnterior: anterior,
    receitas: porCategoria(receitas),
    despesas: porCategoria(despesas),
    totais: {
      receitas: totalReceitas,
      despesas: totalDespesas,
      resultado,
      margem:
        totalReceitas > 0 ? arredondar((resultado / totalReceitas) * 100) : null
    },
    comparacao: {
      receitas: receitasAnterior,
      despesas: despesasAnterior,
      resultado: resultadoAnterior,
      variacaoReceitas: variacao(totalReceitas, receitasAnterior),
      variacaoDespesas: variacao(totalDespesas, despesasAnterior),
      variacaoResultado: variacao(resultado, resultadoAnterior)
    }
  };
};

export default DreService;
