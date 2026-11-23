import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import { colunasDeFechamentoSql } from "./vendasPorFechamento";
import {
  ehColunaDeOrcamento,
  ehColunaDePerda,
  ehColunaDeAprovacao,
  classificarOrcamento,
  faixaDeEspera,
  mediana,
  SituacaoDoOrcamento,
  FonteDaDecisao,
  FaixaDeEspera
} from "../../helpers/orcamentoEnviado";

/*
 * Painel de ORÇAMENTOS (2026-11-23): os orçamentos enviados no período e o que
 * aconteceu com cada um — aprovado, recusado, o cliente respondeu sem decidir,
 * ou nenhum retorno.
 *
 * ## Um orçamento é uma ENTRADA numa coluna de orçamento
 *
 * Vem da linha do tempo (`TicketEvents` column_changed) e do vínculo atual
 * (`TicketTags`, para o card que entrou antes de existir evento), como em
 * `FechamentosDoMesService`. O card costuma andar de "Orçamento enviado" para
 * "Recuperar orçamento" sem o cliente ter falado nada — é o MESMO orçamento.
 * Por isso entrada que vem menos de 30 dias depois de outra entrada numa
 * coluna de orçamento não abre orçamento novo; depois de 30 dias, sim (o
 * cliente voltou com outro aparelho).
 *
 * ## O retorno é medido DEPOIS do envio
 *
 * Coluna de fechamento, coluna de perda, motivo de finalização e mensagem do
 * cliente: tudo com data posterior à entrada. A conversa de antes é a que
 * levou ao orçamento, não a resposta a ele. Histórico importado
 * (`importedHistory`) não conta — vem com a data original.
 */

const JANELA_DO_MESMO_ORCAMENTO_DIAS = 30;
const MAX_LINHAS = 1000;

export interface OrcamentoEnviado {
  ticketId: number;
  uuid: string | null;
  nome: string | null;
  numero: string | null;
  coluna: string | null;
  colunaAtual: string | null;
  atendente: string | null;
  enviadoEm: string;
  value: number;
  situacao: SituacaoDoOrcamento;
  fonte: FonteDaDecisao | null;
  decididoEm: string | null;
  primeiraRespostaEm: string | null;
  respostas: number;
  /** atendimento finalizado depois do envio */
  finalizado: boolean;
  motivo: string | null;
  /** só para sem retorno */
  faixa: FaixaDeEspera | null;
  /** quem marcou à mão, quando a fonte é "manual" */
  marcadoPor: string | null;
}

export interface PainelDeOrcamentos {
  periodo: { de: string | null; ate: string | null };
  colunas: string[];
  resumo: {
    enviados: number;
    aprovados: number;
    recusados: number;
    respondeu: number;
    semRetorno: number;
    aprovadosPelaConversa: number;
    recusadosPelaConversa: number;
    /** (enviados − sem retorno) ÷ enviados, em % */
    taxaDeRetorno: number | null;
    /** aprovados ÷ (aprovados + recusados), em % */
    taxaDeAprovacao: number | null;
    /** horas até a primeira mensagem do cliente depois do envio */
    medianaHorasAteResposta: number | null;
    amostraResposta: number;
    valorOrcado: number;
    valorAprovado: number;
    valorSemRetorno: number;
    semRetornoPorFaixa: Record<FaixaDeEspera, number>;
  };
  orcamentos: OrcamentoEnviado[];
  truncado: boolean;
}

const pct = (a: number, b: number): number | null => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

const iso = (d: any): string | null => (d ? new Date(d).toISOString() : null);

interface Entrada {
  companyId: number;
  inicio: Date | null;
  fim: Date | null;
  de: string | null;
  ate: string | null;
  agora?: number;
}

const OrcamentosEnviadosService = async ({
  companyId,
  inicio,
  fim,
  de,
  ate,
  agora = Date.now()
}: Entrada): Promise<PainelDeOrcamentos> => {
  const tags = await sequelize.query<{ id: number; name: string; papel: string | null }>(
    `SELECT "id", "name", "papel" FROM "Tags" WHERE "companyId" = :companyId AND "kanban" = 1`,
    { replacements: { companyId }, type: QueryTypes.SELECT }
  );
  const fechamento = await sequelize.query<{ id: number }>(colunasDeFechamentoSql, {
    replacements: { companyId },
    type: QueryTypes.SELECT
  });

  const orcTags = tags.filter(t => ehColunaDeOrcamento(t.name, t.papel));
  const orcIds = orcTags.map(t => Number(t.id));
  const fechIds = Array.from(
    new Set([
      ...fechamento.map(t => Number(t.id)),
      ...tags.filter(t => ehColunaDeAprovacao(t.name, t.papel)).map(t => Number(t.id))
    ])
  ).filter(id => !orcIds.includes(id));
  const perdaIds = tags
    .filter(t => !orcIds.includes(Number(t.id)) && ehColunaDePerda(t.name, t.papel))
    .map(t => Number(t.id));

  const vazio: PainelDeOrcamentos = {
    periodo: { de, ate },
    colunas: orcTags.map(t => t.name),
    resumo: {
      enviados: 0,
      aprovados: 0,
      recusados: 0,
      respondeu: 0,
      semRetorno: 0,
      aprovadosPelaConversa: 0,
      recusadosPelaConversa: 0,
      taxaDeRetorno: null,
      taxaDeAprovacao: null,
      medianaHorasAteResposta: null,
      amostraResposta: 0,
      valorOrcado: 0,
      valorAprovado: 0,
      valorSemRetorno: 0,
      semRetornoPorFaixa: { ate1d: 0, de1a3d: 0, de3a7d: 0, mais7d: 0 }
    },
    orcamentos: [],
    truncado: false
  };
  if (!orcIds.length) return vazio;

  // Listas vazias viram [0]: `IN ()` é erro de sintaxe, e id 0 não existe.
  const lista = (ids: number[]) => (ids.length ? ids : [0]);
  const texto = (ids: number[]) => lista(ids).map(String);

  const linhas = await sequelize.query<any>(
    `
    WITH entradas AS (
      SELECT e."ticketId", CAST(e."payload"->>'toTagId' AS integer) AS "tagId", e."createdAt"
        FROM "TicketEvents" e
       WHERE e."companyId" = :companyId
         AND e."type" = 'column_changed'
         AND e."payload"->>'toTagId' IN (:orcTxt)
      UNION ALL
      SELECT tt."ticketId", tt."tagId", tt."createdAt"
        FROM "TicketTags" tt
       WHERE tt."tagId" IN (:orcIds)
    ),
    marcadas AS (
      SELECT en.*,
             lag(en."createdAt") OVER (PARTITION BY en."ticketId" ORDER BY en."createdAt") AS "anterior"
        FROM entradas en
    ),
    orc AS (
      SELECT DISTINCT ON (m."ticketId") m."ticketId", m."tagId", m."createdAt" AS "enviadoEm"
        FROM marcadas m
       WHERE (CAST(:inicio AS timestamptz) IS NULL OR m."createdAt" >= :inicio)
         AND (CAST(:fim AS timestamptz) IS NULL OR m."createdAt" <= :fim)
         AND (m."anterior" IS NULL
              OR m."anterior" < m."createdAt" - interval '${JANELA_DO_MESMO_ORCAMENTO_DIAS} days')
       ORDER BY m."ticketId", m."createdAt" ASC
    )
    SELECT o."ticketId", o."enviadoEm",
           t."uuid", t."status", coalesce(t."value", 0) AS "value", t."closeReason",
           c."name" AS "nome", c."number" AS "numero",
           u."name" AS "atendente",
           tg."name" AS "coluna",
           (SELECT ta."name" FROM "TicketTags" tta
              JOIN "Tags" ta ON ta."id" = tta."tagId" AND ta."kanban" = 1
             WHERE tta."ticketId" = o."ticketId"
             ORDER BY tta."createdAt" DESC LIMIT 1) AS "colunaAtual",
           (SELECT min(x."createdAt") FROM (
              SELECT e."createdAt" FROM "TicketEvents" e
               WHERE e."companyId" = :companyId AND e."ticketId" = o."ticketId"
                 AND e."type" = 'column_changed' AND e."payload"->>'toTagId' IN (:fechTxt)
              UNION ALL
              SELECT tt."createdAt" FROM "TicketTags" tt
               WHERE tt."ticketId" = o."ticketId" AND tt."tagId" IN (:fechIds)
            ) x WHERE x."createdAt" >= o."enviadoEm") AS "aprovadoEm",
           (SELECT min(x."createdAt") FROM (
              SELECT e."createdAt" FROM "TicketEvents" e
               WHERE e."companyId" = :companyId AND e."ticketId" = o."ticketId"
                 AND e."type" = 'column_changed' AND e."payload"->>'toTagId' IN (:perdaTxt)
              UNION ALL
              SELECT tt."createdAt" FROM "TicketTags" tt
               WHERE tt."ticketId" = o."ticketId" AND tt."tagId" IN (:perdaIds)
            ) x WHERE x."createdAt" >= o."enviadoEm") AS "perdidoEm",
           (SELECT max(e."createdAt") FROM "TicketEvents" e
             WHERE e."companyId" = :companyId AND e."ticketId" = o."ticketId"
               AND e."type" = 'closed' AND e."createdAt" >= o."enviadoEm") AS "finalizadoEm",
           cr."outcome" AS "motivoResultado",
           dm."decisao" AS "decisaoManual", dm."createdAt" AS "decisaoManualEm", dm."autor" AS "decisaoManualPor",
           (SELECT count(*) FROM "Messages" m
             WHERE m."companyId" = :companyId AND m."ticketId" = o."ticketId"
               AND m."fromMe" = false AND NOT m."importedHistory"
               AND m."createdAt" > o."enviadoEm") AS "respostas",
           (SELECT min(m."createdAt") FROM "Messages" m
             WHERE m."companyId" = :companyId AND m."ticketId" = o."ticketId"
               AND m."fromMe" = false AND NOT m."importedHistory"
               AND m."createdAt" > o."enviadoEm") AS "primeiraRespostaEm"
      FROM orc o
      JOIN "Tickets" t ON t."id" = o."ticketId" AND t."companyId" = :companyId AND NOT t."isGroup"
      LEFT JOIN "Contacts" c ON c."id" = t."contactId"
      LEFT JOIN "Users" u ON u."id" = t."userId"
      LEFT JOIN "Tags" tg ON tg."id" = o."tagId"
      LEFT JOIN "TicketCloseReasons" cr ON cr."id" = t."closeReasonId"
      -- a marcação mais recente do painel, feita DEPOIS do envio; "limpar"
      -- grava decisao nula e devolve o orçamento à dedução automática
      LEFT JOIN LATERAL (
        SELECT e."payload"->>'decisao' AS "decisao", e."createdAt",
               coalesce(ue."name", e."payload"->>'userName') AS "autor"
          FROM "TicketEvents" e
          LEFT JOIN "Users" ue ON ue."id" = e."userId"
         WHERE e."companyId" = :companyId AND e."ticketId" = o."ticketId"
           AND e."type" = 'quote_decision' AND e."createdAt" >= o."enviadoEm"
         ORDER BY e."createdAt" DESC LIMIT 1
      ) dm ON true
     ORDER BY o."enviadoEm" DESC
    `,
    {
      replacements: {
        companyId,
        inicio,
        fim,
        orcIds: lista(orcIds),
        orcTxt: texto(orcIds),
        fechIds: lista(fechIds),
        fechTxt: texto(fechIds),
        perdaIds: lista(perdaIds),
        perdaTxt: texto(perdaIds)
      },
      type: QueryTypes.SELECT
    }
  );

  // As mensagens do cliente só de quem respondeu e não tem decisão registrada
  // pela equipe: é o único caso em que a conversa decide.
  const precisamDaConversa = linhas.filter(
    l =>
      Number(l.respostas) > 0 &&
      !l.decisaoManual &&
      !l.aprovadoEm &&
      !l.perdidoEm &&
      !(l.finalizadoEm && (l.motivoResultado === "ganho" || l.motivoResultado === "perda"))
  );
  const respostasPorTicket = new Map<number, { body: string | null; createdAt: Date }[]>();
  if (precisamDaConversa.length) {
    const desde = precisamDaConversa.reduce(
      (min, l) => (new Date(l.enviadoEm) < min ? new Date(l.enviadoEm) : min),
      new Date(precisamDaConversa[0].enviadoEm)
    );
    const msgs = await sequelize.query<any>(
      `SELECT m."ticketId", m."body", m."createdAt"
         FROM "Messages" m
        WHERE m."companyId" = :companyId
          AND m."ticketId" IN (:ids)
          AND m."fromMe" = false AND NOT m."importedHistory"
          AND m."createdAt" > :desde
        ORDER BY m."createdAt" ASC`,
      {
        replacements: { companyId, ids: precisamDaConversa.map(l => l.ticketId), desde },
        type: QueryTypes.SELECT
      }
    );
    const enviadoPorTicket = new Map(precisamDaConversa.map(l => [Number(l.ticketId), new Date(l.enviadoEm)]));
    for (const m of msgs) {
      const id = Number(m.ticketId);
      const enviado = enviadoPorTicket.get(id);
      if (!enviado || new Date(m.createdAt) <= enviado) continue;
      if (!respostasPorTicket.has(id)) respostasPorTicket.set(id, []);
      respostasPorTicket.get(id).push({ body: m.body, createdAt: m.createdAt });
    }
  }

  const resumo = { ...vazio.resumo, semRetornoPorFaixa: { ...vazio.resumo.semRetornoPorFaixa } };
  const horasAteResposta: number[] = [];

  const orcamentos: OrcamentoEnviado[] = linhas.map(l => {
    const motivoValido = l.finalizadoEm ? l.motivoResultado : null;
    const respostas = respostasPorTicket.get(Number(l.ticketId)) || [];
    const nRespostas = Number(l.respostas) || 0;
    const r = classificarOrcamento({
      enviadoEm: l.enviadoEm,
      decisaoManual: l.decisaoManual,
      decisaoManualEm: l.decisaoManualEm,
      aprovadoEm: l.aprovadoEm,
      perdidoEm: l.perdidoEm,
      motivoResultado: motivoValido,
      // quem respondeu mas já tem decisão da equipe não precisou das mensagens;
      // o marcador só garante que não caia em "sem retorno"
      respostas: respostas.length
        ? respostas
        : nRespostas > 0
        ? [{ body: null, createdAt: l.primeiraRespostaEm }]
        : []
    });
    const value = Number(l.value) || 0;

    resumo.enviados += 1;
    if (value > 0) resumo.valorOrcado += value;
    if (r.situacao === "aprovado") {
      resumo.aprovados += 1;
      resumo.valorAprovado += value;
      if (r.fonte === "conversa") resumo.aprovadosPelaConversa += 1;
    } else if (r.situacao === "recusado") {
      resumo.recusados += 1;
      if (r.fonte === "conversa") resumo.recusadosPelaConversa += 1;
    } else if (r.situacao === "respondeu") {
      resumo.respondeu += 1;
    } else {
      resumo.semRetorno += 1;
      resumo.valorSemRetorno += value;
    }

    const faixa = r.situacao === "sem_retorno" ? faixaDeEspera(l.enviadoEm, agora) : null;
    if (faixa) resumo.semRetornoPorFaixa[faixa] += 1;

    if (l.primeiraRespostaEm) {
      horasAteResposta.push(
        (new Date(l.primeiraRespostaEm).getTime() - new Date(l.enviadoEm).getTime()) / 3600000
      );
    }

    return {
      ticketId: Number(l.ticketId),
      uuid: l.uuid || null,
      nome: l.nome || null,
      numero: l.numero || null,
      coluna: l.coluna || null,
      colunaAtual: l.colunaAtual || null,
      atendente: l.atendente || null,
      enviadoEm: iso(l.enviadoEm),
      value,
      situacao: r.situacao,
      fonte: r.fonte,
      decididoEm: iso(r.decididoEm),
      primeiraRespostaEm: iso(l.primeiraRespostaEm),
      respostas: nRespostas,
      finalizado: !!l.finalizadoEm,
      motivo: l.finalizadoEm ? l.closeReason || null : null,
      faixa,
      marcadoPor: r.fonte === "manual" ? l.decisaoManualPor || null : null
    };
  });

  resumo.taxaDeRetorno = pct(resumo.enviados - resumo.semRetorno, resumo.enviados);
  resumo.taxaDeAprovacao = pct(resumo.aprovados, resumo.aprovados + resumo.recusados);
  const med = mediana(horasAteResposta);
  resumo.medianaHorasAteResposta = med === null ? null : Math.round(med * 10) / 10;
  resumo.amostraResposta = horasAteResposta.length;
  resumo.valorOrcado = Math.round(resumo.valorOrcado * 100) / 100;
  resumo.valorAprovado = Math.round(resumo.valorAprovado * 100) / 100;
  resumo.valorSemRetorno = Math.round(resumo.valorSemRetorno * 100) / 100;

  // Quem precisa de ação primeiro: sem retorno do mais antigo, depois quem
  // respondeu sem decidir; os decididos por último, do mais recente.
  const ordem: Record<SituacaoDoOrcamento, number> = { sem_retorno: 0, respondeu: 1, aprovado: 2, recusado: 3 };
  orcamentos.sort((a, b) => {
    if (ordem[a.situacao] !== ordem[b.situacao]) return ordem[a.situacao] - ordem[b.situacao];
    const ta = new Date(a.enviadoEm).getTime();
    const tb = new Date(b.enviadoEm).getTime();
    return a.situacao === "sem_retorno" || a.situacao === "respondeu" ? ta - tb : tb - ta;
  });

  return {
    periodo: { de, ate },
    colunas: orcTags.map(t => t.name),
    resumo,
    orcamentos: orcamentos.slice(0, MAX_LINHAS),
    truncado: orcamentos.length > MAX_LINHAS
  };
};

export default OrcamentosEnviadosService;
