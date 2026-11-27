import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import { fimDoDia, inicioDoDia } from "../../helpers/periodoDoRelatorio";

interface Request {
  companyId: number;
  /** AAAA-MM-DD, dia civil do Brasil. */
  dateFrom: string;
  dateTo: string;
}

export interface LinhaPorAtendente {
  userId: number | null;
  userName: string | null;
  enviadas: number;
  respondidas: number;
  media: number | null;
}

export interface RelatorioDeSatisfacao {
  enviadas: number;
  respondidas: number;
  /** Respondidas ÷ enviadas, em %, uma casa. Nulo sem envio. */
  taxaDeResposta: number | null;
  /** Média das notas (1 a 5), duas casas. Nulo sem resposta. */
  media: number | null;
  /** Notas 4 e 5 ÷ respondidas, em %. Nulo sem resposta. */
  satisfeitos: number | null;
  /** Quantas notas de cada valor, de 1 a 5. */
  distribuicao: Record<1 | 2 | 3 | 4 | 5, number>;
  porAtendente: LinhaPorAtendente[];
  /**
   * A pesquisa da ENTREGA (coluna do Kanban, antes do Google), à parte: a
   * escala é outra (Excelente / Boa / Pode melhorar) e misturar numa média
   * de 1 a 5 faria um "Boa" valer 2.
   */
  entrega: RelatorioDaEntrega;
}

export interface RelatorioDaEntrega {
  enviadas: number;
  respondidas: number;
  taxaDeResposta: number | null;
  excelente: number;
  boa: number;
  podeMelhorar: number;
  /** Respostas que receberam o link do Google. */
  linksDoGoogle: number;
}

const umaCasa = (n: number): number => Math.round(n * 10) / 10;
const duasCasas = (n: number): number => Math.round(n * 100) / 100;

/**
 * As pesquisas de satisfação ENVIADAS no período e o que voltou delas.
 *
 * O corte é pelo envio, não pela resposta: a pergunta é "dos atendimentos
 * finalizados neste período, quanto o cliente gostou". Uma resposta que chega
 * às 00:10 do dia seguinte conta para o dia em que o atendimento foi
 * finalizado.
 *
 * A taxa de resposta vai junto da média porque uma média de 4,8 sobre 5
 * respostas em 300 envios não diz o mesmo que sobre 200.
 */
const RelatorioDeSatisfacaoService = async ({
  companyId,
  dateFrom,
  dateTo
}: Request): Promise<RelatorioDeSatisfacao> => {
  const replacements = {
    companyId,
    de: inicioDoDia(dateFrom),
    ate: fimDoDia(dateTo)
  };

  const linhas: any[] = await sequelize.query(
    `SELECT s."userId",
            coalesce(u."name", max(s."userName")) AS "userName",
            count(*)::int AS enviadas,
            count(s.rate)::int AS respondidas,
            avg(s.rate)::float AS media,
            count(*) FILTER (WHERE s.rate = 1)::int AS n1,
            count(*) FILTER (WHERE s.rate = 2)::int AS n2,
            count(*) FILTER (WHERE s.rate = 3)::int AS n3,
            count(*) FILTER (WHERE s.rate = 4)::int AS n4,
            count(*) FILTER (WHERE s.rate = 5)::int AS n5
       FROM "SatisfactionSurveys" s
       LEFT JOIN "Users" u ON u.id = s."userId"
      WHERE s."companyId" = :companyId
        AND s."sentAt" BETWEEN :de AND :ate
        AND s.escala = '1a5'
      GROUP BY s."userId", u."name"`,
    { replacements, type: QueryTypes.SELECT }
  );

  const distribuicao = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let enviadas = 0;
  let respondidas = 0;
  let soma = 0;

  const porAtendente: LinhaPorAtendente[] = linhas.map(l => {
    enviadas += l.enviadas;
    respondidas += l.respondidas;
    for (const n of [1, 2, 3, 4, 5] as const) {
      distribuicao[n] += l[`n${n}`];
      soma += n * l[`n${n}`];
    }
    return {
      userId: l.userId ?? null,
      userName: l.userName ?? null,
      enviadas: l.enviadas,
      respondidas: l.respondidas,
      media: l.media === null ? null : duasCasas(l.media)
    };
  });

  const [e]: any[] = await sequelize.query(
    `SELECT count(*)::int AS enviadas,
            count(s.rate)::int AS respondidas,
            count(*) FILTER (WHERE s.rate = 3)::int AS excelente,
            count(*) FILTER (WHERE s.rate = 2)::int AS boa,
            count(*) FILTER (WHERE s.rate = 1)::int AS "podeMelhorar",
            count(s."googleLinkSentAt")::int AS "linksDoGoogle"
       FROM "SatisfactionSurveys" s
      WHERE s."companyId" = :companyId
        AND s."sentAt" BETWEEN :de AND :ate
        AND s.escala = '3'`,
    { replacements, type: QueryTypes.SELECT }
  );
  const entrega: RelatorioDaEntrega = {
    enviadas: e?.enviadas || 0,
    respondidas: e?.respondidas || 0,
    taxaDeResposta: e?.enviadas
      ? umaCasa((e.respondidas / e.enviadas) * 100)
      : null,
    excelente: e?.excelente || 0,
    boa: e?.boa || 0,
    podeMelhorar: e?.podeMelhorar || 0,
    linksDoGoogle: e?.linksDoGoogle || 0
  };

  porAtendente.sort(
    (a, b) => b.respondidas - a.respondidas || b.enviadas - a.enviadas
  );

  return {
    enviadas,
    respondidas,
    taxaDeResposta: enviadas ? umaCasa((respondidas / enviadas) * 100) : null,
    media: respondidas ? duasCasas(soma / respondidas) : null,
    satisfeitos: respondidas
      ? umaCasa(((distribuicao[4] + distribuicao[5]) / respondidas) * 100)
      : null,
    distribuicao,
    porAtendente,
    entrega
  };
};

export default RelatorioDeSatisfacaoService;
