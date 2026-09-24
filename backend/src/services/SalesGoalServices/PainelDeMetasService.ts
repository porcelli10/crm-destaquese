import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import User from "../../models/User";
import SalesGoal from "../../models/SalesGoal";
import { limitesDoMes } from "../../helpers/metaDeVenda";

/*
 * O painel de metas: quanto cada vendedor vendeu no mês, contra a meta dele.
 *
 * ## Venda é a MESMA dos Relatórios
 *
 * Valor > 0 E o card na coluna de fechamento do funil dele (o do ticket, ou o
 * padrão da empresa) — a régua de `ReportService/vendas.ts` e da conversão
 * que vai para a Meta. Uma terceira régua faria o painel dizer "você vendeu
 * R$ 8 mil" e o relatório dizer outra coisa.
 *
 * ## O mês é o da ENTRADA na coluna de fechamento
 *
 * Aqui o corte é diferente do relatório, de propósito: a pergunta é "quanto
 * fechei ESTE mês", não "dos atendimentos abertos este mês, quantos viraram
 * venda". A data é `TicketTags.createdAt` da coluna de fechamento — o instante
 * em que o negócio fechou. `min()` porque a tabela não tem índice único.
 *
 * ## De quem é a venda
 *
 * `commissionUserId` — o beneficiário congelado no fechamento — e, sem ele, o
 * dono do atendimento. Venda sem nenhum dos dois (o aceite pelo celular não
 * traz identidade) vai para "sem vendedor", que só o admin vê: somá-la a
 * alguém inventaria autoria.
 */

export interface LinhaDoPainel {
  userId: number;
  name: string;
  profilePicUrl: string | null;
  valueTarget: number | null;
  countTarget: number | null;
  value: number;
  count: number;
}

export interface Painel {
  month: string;
  vendedores: LinhaDoPainel[];
  semVendedor: { value: number; count: number } | null;
  colunaDeFechamentoConfigurada: boolean;
}

const dinheiro = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;

export const vendasDoMesSql = `
  WITH padrao AS (
    SELECT pp."id" FROM "Pipelines" pp
     WHERE pp."companyId" = :companyId
     ORDER BY pp."position" ASC, pp."id" ASC
     LIMIT 1
  ),
  fechadas AS (
    SELECT t."id",
           coalesce(t."value", 0) AS "value",
           coalesce(t."commissionUserId", t."userId") AS "vendedor",
           (SELECT min(tt."createdAt") FROM "TicketTags" tt
             WHERE tt."ticketId" = t."id" AND tt."tagId" = p."closedTagId") AS "fechouEm"
      FROM "Tickets" t
      JOIN "Pipelines" p
        ON p."id" = coalesce(t."pipelineId", (SELECT "id" FROM padrao))
     WHERE t."companyId" = :companyId
       AND coalesce(t."value", 0) > 0
       AND p."closedTagId" IS NOT NULL
  )
  SELECT "vendedor" AS "userId",
         count(*) AS "count",
         coalesce(sum("value"), 0) AS "value"
    FROM fechadas
   WHERE "fechouEm" >= :inicio AND "fechouEm" < :fim
   GROUP BY "vendedor"`;

const PainelDeMetasService = async ({
  companyId,
  month,
  userId,
  admin
}: {
  companyId: number;
  month: string;
  userId: number;
  admin: boolean;
}): Promise<Painel> => {
  const { inicio, fim } = limitesDoMes(month);

  const [usuarios, metas, vendas, comColuna] = await Promise.all([
    User.findAll({
      where: admin ? { companyId } : { companyId, id: userId },
      attributes: ["id", "name", "profilePicUrl"],
      order: [["name", "ASC"]]
    }),
    SalesGoal.findAll({
      where: admin ? { companyId, month } : { companyId, month, userId },
      attributes: ["userId", "valueTarget", "countTarget"]
    }),
    sequelize.query(vendasDoMesSql, {
      replacements: { companyId, inicio, fim },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>,
    sequelize
      .query(
        `SELECT count(*) AS n FROM "Pipelines"
          WHERE "companyId" = :companyId AND "closedTagId" IS NOT NULL`,
        { replacements: { companyId }, type: QueryTypes.SELECT }
      )
      .then((rows: any[]) => Number(rows[0]?.n) > 0)
  ]);

  const metaPorUsuario = new Map<number, SalesGoal>();
  for (const m of metas) metaPorUsuario.set(Number(m.userId), m);

  const vendaPorUsuario = new Map<number | null, { value: number; count: number }>();
  for (const v of vendas) {
    const id = v.userId === null || v.userId === undefined ? null : Number(v.userId);
    vendaPorUsuario.set(id, { value: dinheiro(v.value), count: Number(v.count) || 0 });
  }

  const ids = new Set(usuarios.map(u => u.id));

  const vendedores: LinhaDoPainel[] = usuarios.map(u => {
    const meta = metaPorUsuario.get(u.id);
    const venda = vendaPorUsuario.get(u.id) || { value: 0, count: 0 };
    return {
      userId: u.id,
      name: u.name,
      profilePicUrl: u.profilePicUrl ?? null,
      valueTarget:
        meta?.valueTarget === null || meta?.valueTarget === undefined
          ? null
          : dinheiro(meta.valueTarget),
      countTarget:
        meta?.countTarget === null || meta?.countTarget === undefined
          ? null
          : Number(meta.countTarget),
      value: venda.value,
      count: venda.count
    };
  });

  // Venda de quem não é usuário desta empresa (apagado, ou sem dono): só o
  // admin vê, somada numa linha à parte.
  let semVendedor: { value: number; count: number } | null = null;
  if (admin) {
    semVendedor = { value: 0, count: 0 };
    for (const [id, v] of vendaPorUsuario) {
      if (id !== null && ids.has(id)) continue;
      semVendedor.value = dinheiro(semVendedor.value + v.value);
      semVendedor.count += v.count;
    }
  }

  return {
    month,
    vendedores,
    semVendedor,
    colunaDeFechamentoConfigurada: comColuna
  };
};

export default PainelDeMetasService;
