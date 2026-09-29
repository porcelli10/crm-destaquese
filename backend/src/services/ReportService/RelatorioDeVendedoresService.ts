import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import User from "../../models/User";
import { fechadasCte, diaNoBrasil } from "./vendasPorFechamento";

/*
 * Relatório de vendedores, DIA A DIA (2026-09-24).
 *
 * O que cada número é, e de onde sai — nada aqui é estimado:
 *
 * | número             | fonte                                                        | de quem          |
 * |--------------------|--------------------------------------------------------------|------------------|
 * | movimentações      | `TicketEvents` column_changed                                | quem arrastou    |
 * | moveu p/ fechado   | column_changed cujo destino é a coluna de fechamento de um funil | quem arrastou |
 * | cliques em ligar   | `TicketEvents` call_requested (botão do telefone no card)    | quem clicou      |
 * | vendas / valor     | `fechadasCte` — a régua das Metas e dos Relatórios           | beneficiário da comissão, ou o dono |
 * | vendas de ligação  | venda marcada como "ligação" por quem fechou (`Tickets.saleChannel`) | idem |
 * | sem origem         | venda sem `saleChannel` — ninguém respondeu "como foi feita" | idem |
 * | atendimentos       | atendimentos distintos em que a pessoa escreveu pelo painel ou agiu (evento) | quem fez |
 * | conversão          | vendas ÷ atendimentos                                        | —                |
 * | ligações pelo CRM  | `Calls` que o provedor/softphone aceitou (sem `falhou`)      | quem clicou      |
 * | atendidas          | `Calls` com status `encerrada` (o cliente atendeu)           | quem clicou      |
 * | tempo falado       | soma de `Calls.durationSec` das atendidas (duração REAL — na Digital Vox vem da gravação) | quem clicou |
 * | taxa de atendimento| atendidas ÷ ligações pelo CRM                                | —                |
 * | tempo médio        | tempo falado ÷ atendidas                                     | —                |
 *
 * Duas limitações que a tela escreve:
 * - resposta pelo CELULAR não tem autor (o eco da Coexistência não traz
 *   identidade) — o vendedor que atende pelo aparelho aparece com poucos
 *   atendimentos;
 * - o clique em ligar só é registrado desde 2026-09-24.
 *
 * O dia é o civil do BRASIL (`AT TIME ZONE 'America/Sao_Paulo'`): o container
 * roda em UTC, e uma venda às 22h cairia no dia seguinte.
 */

export interface Numeros {
  movimentacoes: number;
  fechamentos: number;
  ligacoes: number;
  vendas: number;
  valor: number;
  vendasDeLigacao: number;
  valorDeLigacao: number;
  vendasSemOrigem: number;
  atendimentos: number;
  ticketMedio: number | null;
  conversao: number | null;
  ligacoesCrm: number;
  atendidas: number;
  /** Segundos. */
  tempoFalado: number;
  taxaAtendimento: number | null;
  /** Segundos. */
  tempoMedio: number | null;
}

export interface LinhaDoVendedor {
  userId: number;
  name: string;
  total: Numeros;
  dias: Record<string, Numeros>;
}

const DIA = /^\d{4}-\d{2}-\d{2}$/;

const vazio = (): Numeros => ({
  movimentacoes: 0,
  fechamentos: 0,
  ligacoes: 0,
  vendas: 0,
  valor: 0,
  vendasDeLigacao: 0,
  valorDeLigacao: 0,
  vendasSemOrigem: 0,
  atendimentos: 0,
  ticketMedio: null,
  conversao: null,
  ligacoesCrm: 0,
  atendidas: 0,
  tempoFalado: 0,
  taxaAtendimento: null,
  tempoMedio: null
});

const dinheiro = (v: unknown): number => Math.round((Number(v) || 0) * 100) / 100;

const fechar = (n: Numeros): Numeros => ({
  ...n,
  valor: dinheiro(n.valor),
  valorDeLigacao: dinheiro(n.valorDeLigacao),
  ticketMedio: n.vendas ? dinheiro(n.valor / n.vendas) : null,
  conversao: n.atendimentos
    ? Math.round((n.vendas / n.atendimentos) * 1000) / 10
    : null,
  taxaAtendimento: n.ligacoesCrm
    ? Math.round((n.atendidas / n.ligacoesCrm) * 1000) / 10
    : null,
  tempoMedio: n.atendidas ? Math.round(n.tempoFalado / n.atendidas) : null
});

const proximoDia = (dia: string): string => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export const eventosSql = `
  SELECT e."userId",
         ${diaNoBrasil('e."createdAt"')} AS "dia",
         count(*) FILTER (WHERE e."type" = 'column_changed') AS "movimentacoes",
         count(*) FILTER (
           WHERE e."type" = 'column_changed'
             AND e."payload"->>'toTagId' IN (
               SELECT CAST("closedTagId" AS text) FROM "Pipelines"
                WHERE "companyId" = :companyId AND "closedTagId" IS NOT NULL)
         ) AS "fechamentos",
         count(*) FILTER (WHERE e."type" IN ('call_requested', 'call_placed')) AS "ligacoes"
    FROM "TicketEvents" e
   WHERE e."companyId" = :companyId
     AND e."userId" IS NOT NULL
     AND e."createdAt" >= :inicio AND e."createdAt" < :fim
   GROUP BY 1, 2`;

/*
 * "Venda de ligação" é o que QUEM FECHOU disse (2026-09-24): a pergunta "como
 * a venda foi feita" aparece quando o card entra na coluna de fechamento. Era
 * inferida do clique no botão de ligar — que não prova que a ligação
 * aconteceu, nem que foi ela que vendeu. O clique continua na coluna própria.
 */
export const vendasSql = `
  WITH ${fechadasCte}
  SELECT "vendedor" AS "userId",
         ${diaNoBrasil('"fechouEm"')} AS "dia",
         count(*) AS "vendas",
         coalesce(sum("value"), 0) AS "valor",
         count(*) FILTER (WHERE "saleChannel" = 'ligacao') AS "vendasDeLigacao",
         coalesce(sum("value") FILTER (WHERE "saleChannel" = 'ligacao'), 0) AS "valorDeLigacao",
         count(*) FILTER (WHERE "saleChannel" IS NULL) AS "vendasSemOrigem"
    FROM fechadas
   WHERE "fechouEm" >= :inicio AND "fechouEm" < :fim
   GROUP BY 1, 2`;

/*
 * As ligações feitas pelo botão "Ligar agora" (tabela `Calls`), no dia do
 * clique. `encerrada` é a atendida — a não atendida termina `nao_atendida`.
 * `falhou` (o provedor recusou) não conta: a ligação nunca saiu.
 */
export const ligacoesSql = `
  SELECT c."userId",
         ${diaNoBrasil('c."createdAt"')} AS "dia",
         count(*) FILTER (WHERE c."status" <> 'falhou') AS "ligacoesCrm",
         count(*) FILTER (WHERE c."status" = 'encerrada') AS "atendidas",
         coalesce(sum(c."durationSec") FILTER (WHERE c."status" = 'encerrada'), 0) AS "tempoFalado"
    FROM "Calls" c
   WHERE c."companyId" = :companyId
     AND c."userId" IS NOT NULL
     AND c."createdAt" >= :inicio AND c."createdAt" < :fim
   GROUP BY 1, 2`;

const toques = `
    SELECT m."userId", m."ticketId", m."createdAt"
      FROM "Messages" m
     WHERE m."companyId" = :companyId
       AND m."fromMe" = true
       AND m."userId" IS NOT NULL
       AND m."createdAt" >= :inicio AND m."createdAt" < :fim
    UNION ALL
    SELECT e."userId", e."ticketId", e."createdAt"
      FROM "TicketEvents" e
     WHERE e."companyId" = :companyId
       AND e."userId" IS NOT NULL
       AND e."createdAt" >= :inicio AND e."createdAt" < :fim`;

/** Por dia E no período inteiro: o total não é a soma dos dias (o mesmo atendimento em dois dias conta uma vez). */
export const atendimentosSql = `
  WITH toques AS (${toques})
  SELECT "userId", ${diaNoBrasil('"createdAt"')} AS "dia",
         count(DISTINCT "ticketId") AS "atendimentos"
    FROM toques GROUP BY 1, 2
  UNION ALL
  SELECT "userId", 'total' AS "dia", count(DISTINCT "ticketId")
    FROM toques GROUP BY 1`;

const RelatorioDeVendedoresService = async ({
  companyId,
  dateFrom,
  dateTo,
  userId,
  admin
}: {
  companyId: number;
  dateFrom: string;
  dateTo: string;
  userId: number;
  admin: boolean;
}) => {
  if (!DIA.test(dateFrom) || !DIA.test(dateTo) || dateFrom > dateTo) {
    throw new Error("período inválido");
  }

  const inicio = `${dateFrom}T00:00:00-03:00`;
  const fim = `${proximoDia(dateTo)}T00:00:00-03:00`;
  const replacements = { companyId, inicio, fim };
  const q = (sql: string) =>
    sequelize.query(sql, { replacements, type: QueryTypes.SELECT }) as unknown as Promise<any[]>;

  const [usuarios, eventos, vendas, atendimentos, colunas, ligacoes] = await Promise.all([
    User.findAll({
      where: admin ? { companyId } : { companyId, id: userId },
      attributes: ["id", "name"],
      order: [["name", "ASC"]]
    }),
    q(eventosSql),
    q(vendasSql),
    q(atendimentosSql),
    q(`SELECT count(*) AS n FROM "Pipelines"
        WHERE "companyId" = :companyId AND "closedTagId" IS NOT NULL`),
    q(ligacoesSql)
  ]);

  // Os dias do período, todos — dia sem nada aparece zerado, não some.
  const dias: string[] = [];
  for (let d = dateFrom; d <= dateTo; d = proximoDia(d)) dias.push(d);

  const linhas = new Map<number, { name: string; total: Numeros; dias: Record<string, Numeros> }>();
  for (const u of usuarios) {
    const porDia: Record<string, Numeros> = {};
    dias.forEach(d => { porDia[d] = vazio(); });
    linhas.set(u.id, { name: u.name, total: vazio(), dias: porDia });
  }

  // Venda sem vendedor que seja usuário desta empresa: linha à parte, só admin.
  const semVendedor = vazio();

  const somar = (alvo: Numeros, row: any, campos: (keyof Numeros)[]) => {
    for (const c of campos) (alvo as any)[c] += Number(row[c]) || 0;
  };

  const aplicar = (row: any, campos: (keyof Numeros)[]) => {
    const linha = row.userId == null ? undefined : linhas.get(Number(row.userId));
    if (!linha) {
      if (admin && campos.includes("vendas")) somar(semVendedor, row, campos);
      return;
    }
    if (linha.dias[row.dia]) somar(linha.dias[row.dia], row, campos);
    somar(linha.total, row, campos);
  };

  eventos.forEach(r => aplicar(r, ["movimentacoes", "fechamentos", "ligacoes"]));
  ligacoes.forEach(r => aplicar(r, ["ligacoesCrm", "atendidas", "tempoFalado"]));
  vendas.forEach(r =>
    aplicar(r, ["vendas", "valor", "vendasDeLigacao", "valorDeLigacao", "vendasSemOrigem"])
  );

  for (const r of atendimentos) {
    const linha = linhas.get(Number(r.userId));
    if (!linha) continue;
    if (r.dia === "total") linha.total.atendimentos = Number(r.atendimentos) || 0;
    else if (linha.dias[r.dia]) linha.dias[r.dia].atendimentos = Number(r.atendimentos) || 0;
  }

  const vendedores = [...linhas.entries()].map(([id, l]) => ({
    userId: id,
    name: l.name,
    total: fechar(l.total),
    dias: Object.fromEntries(dias.map(d => [d, fechar(l.dias[d])]))
  }));

  return {
    dateFrom,
    dateTo,
    dias,
    vendedores,
    semVendedor: admin ? fechar(semVendedor) : null,
    colunaDeFechamentoConfigurada: Number(colunas[0]?.n) > 0,
    ligacoesDesde: "2026-09-24"
  };
};

export default RelatorioDeVendedoresService;
