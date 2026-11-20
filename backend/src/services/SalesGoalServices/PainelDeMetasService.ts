import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import User from "../../models/User";
import SalesGoal from "../../models/SalesGoal";
import { limitesDoMes } from "../../helpers/metaDeVenda";
import { fechadasCte, colunasDeFechamentoSql } from "../ReportService/vendasPorFechamento";
import { NOME_DA_ETIQUETA_DE_AGENDAMENTO } from "../ReportService/agendamento";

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
 * ## O mês é o da DATA DA VENDA
 *
 * A pergunta é "quanto vendi ESTE mês", não "dos atendimentos abertos este
 * mês, quantos viraram venda". A data é a `vendeuEm` da `fechadasCte`: a "Data
 * da venda" que quem lançou o valor informou (`Tickets.valueAt`). Até
 * 2026-11-20 era a entrada do card na coluna de fechamento
 * (`TicketTags.createdAt`), que é recriada quando o card sai e volta — um
 * Kanban reorganizado jogava vendas antigas na meta do mês. Ver o cabeçalho
 * de `vendasPorFechamento.ts`.
 *
 * ## De quem é a venda
 *
 * Quem FECHOU: o beneficiário congelado da comissão (`commissionUserId`), e sem
 * ele quem moveu o card para a coluna de fechamento, e por último o dono do
 * atendimento. A régua mora na `fechadasCte` e é a mesma do relatório de
 * vendedores — ver o comentário dela sobre por que "o dono do atendimento" não
 * servia: quem trabalha pelo Kanban não ACEITA o atendimento, e a meta
 * individual ficava zerada com o vendedor tendo vendido.
 *
 * Venda que nenhuma pessoa fechou (a API externa e as automações movem card sem
 * autor) vai para "sem vendedor", que só o admin vê: somá-la a alguém
 * inventaria autoria.
 */

export interface LinhaDoPainel {
  userId: number;
  name: string;
  profilePicUrl: string | null;
  valueTarget: number | null;
  countTarget: number | null;
  callsTarget: number | null;
  schedulesTarget: number | null;
  value: number;
  count: number;
  /** cliques no botão de ligar, pela própria pessoa */
  calls: number;
  /** cards que a própria pessoa arrastou para "Agendado" */
  schedules: number;
  /** ligações do "Ligar agora" em que o cliente atendeu */
  answeredCalls: number;
  /** segundos falados nessas ligações (duração real) */
  talkSeconds: number;
}

export interface Painel {
  month: string;
  vendedores: LinhaDoPainel[];
  semVendedor: { value: number; count: number } | null;
  colunaDeFechamentoConfigurada: boolean;
}

const dinheiro = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;

export const vendasDoMesSql = `
  WITH ${fechadasCte}
  SELECT "vendedor" AS "userId",
         count(*) AS "count",
         coalesce(sum("value"), 0) AS "value"
    FROM fechadas
   WHERE "vendeuEm" >= :inicio AND "vendeuEm" < :fim
   GROUP BY "vendedor"`;

/*
 * Ligações e agendamentos saem da LINHA DO TEMPO (`TicketEvents`), creditados
 * a quem fez — não ao dono do atendimento:
 * - ligação: `call_requested`, o clique no botão de ligar (registrado desde
 *   2026-09-24);
 * - agendamento: `column_changed` cujo destino é uma coluna chamada
 *   "Agendado" — o mesmo nome que os Relatórios usam para a taxa de
 *   agendamento. Card movido por automação ou pelo agente de IA não tem
 *   pessoa e não entra na meta de ninguém.
 */
export const atividadesDoMesSql = `
  SELECT e."userId",
         count(*) FILTER (WHERE e."type" IN ('call_requested', 'call_placed')) AS "calls",
         count(*) FILTER (
           WHERE e."type" = 'column_changed'
             AND e."payload"->>'toTagId' IN (
               SELECT CAST(tg."id" AS text) FROM "Tags" tg
                WHERE tg."companyId" = :companyId
                  AND lower(trim(tg."name")) = '${NOME_DA_ETIQUETA_DE_AGENDAMENTO}')
         ) AS "schedules"
    FROM "TicketEvents" e
   WHERE e."companyId" = :companyId
     AND e."userId" IS NOT NULL
     AND e."createdAt" >= :inicio AND e."createdAt" < :fim
   GROUP BY e."userId"`;

/*
 * Ligações ATENDIDAS e tempo falado saem da tabela `Calls` (o botão "Ligar
 * agora"), no mês do clique — a mesma régua do relatório de vendedores.
 */
export const ligacoesDoMesSql = `
  SELECT c."userId",
         count(*) FILTER (WHERE c."status" = 'encerrada') AS "answeredCalls",
         coalesce(sum(c."durationSec") FILTER (WHERE c."status" = 'encerrada'), 0) AS "talkSeconds"
    FROM "Calls" c
   WHERE c."companyId" = :companyId
     AND c."userId" IS NOT NULL
     AND c."createdAt" >= :inicio AND c."createdAt" < :fim
   GROUP BY c."userId"`;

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

  const [usuarios, metas, vendas, comColuna, atividades, ligacoes] = await Promise.all([
    User.findAll({
      where: admin ? { companyId } : { companyId, id: userId },
      attributes: ["id", "name", "profilePicUrl"],
      order: [["name", "ASC"]]
    }),
    SalesGoal.findAll({
      where: admin ? { companyId, month } : { companyId, month, userId },
      attributes: ["userId", "valueTarget", "countTarget", "callsTarget", "schedulesTarget"]
    }),
    sequelize.query(vendasDoMesSql, {
      replacements: { companyId, inicio, fim },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>,
    sequelize
      .query(
        `SELECT count(*) AS n FROM (${colunasDeFechamentoSql}) fc`,
        { replacements: { companyId }, type: QueryTypes.SELECT }
      )
      .then((rows: any[]) => Number(rows[0]?.n) > 0),
    sequelize.query(atividadesDoMesSql, {
      replacements: { companyId, inicio, fim },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>,
    sequelize.query(ligacoesDoMesSql, {
      replacements: { companyId, inicio, fim },
      type: QueryTypes.SELECT
    }) as unknown as Promise<any[]>
  ]);

  const ligacaoPorUsuario = new Map<number, { answeredCalls: number; talkSeconds: number }>();
  for (const l of ligacoes) {
    ligacaoPorUsuario.set(Number(l.userId), {
      answeredCalls: Number(l.answeredCalls) || 0,
      talkSeconds: Number(l.talkSeconds) || 0
    });
  }

  const atividadePorUsuario = new Map<number, { calls: number; schedules: number }>();
  for (const a of atividades) {
    atividadePorUsuario.set(Number(a.userId), {
      calls: Number(a.calls) || 0,
      schedules: Number(a.schedules) || 0
    });
  }
  const inteiroOuNulo = (v: unknown): number | null =>
    v === null || v === undefined ? null : Number(v);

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
      callsTarget: inteiroOuNulo(meta?.callsTarget),
      schedulesTarget: inteiroOuNulo(meta?.schedulesTarget),
      value: venda.value,
      count: venda.count,
      calls: atividadePorUsuario.get(u.id)?.calls || 0,
      schedules: atividadePorUsuario.get(u.id)?.schedules || 0,
      answeredCalls: ligacaoPorUsuario.get(u.id)?.answeredCalls || 0,
      talkSeconds: ligacaoPorUsuario.get(u.id)?.talkSeconds || 0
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
