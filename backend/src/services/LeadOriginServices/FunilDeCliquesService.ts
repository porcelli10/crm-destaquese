import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import { inicioDoDia, fimDoDia } from "../../helpers/periodoDoRelatorio";

interface Request {
  companyId: number;
  /** AAAA-MM-DD, dia civil do Brasil. Uma ponta só é aceita. */
  dateFrom?: string;
  dateTo?: string;
}

const n = (v: any): number => Number(v) || 0;

/**
 * O funil da landing até o atendimento: quantos clicaram, quantos viraram
 * conversa, e de onde vieram os atendimentos do período.
 *
 * Responde "o Google diz 500 e o CRM conta 197": a primeira metade do buraco é
 * gente que clicou e não mandou a mensagem (`cliques - conversas`), a segunda é
 * gente que mandou e não foi reconhecida (`semOrigem`, e `googlePelaFrase`, que
 * é Google SEM `gclid` — a conversão dele não volta ao Google Ads).
 *
 * Os atendimentos são classificados em categorias que NÃO se sobrepõem — a
 * ordem da lista é a precedência — para que a soma feche com o total:
 * clique registrado > referral da Meta > frase do Google > outra frase > nada.
 * `importedHistory` fica de fora, como em todo relatório.
 *
 * Um clique pertence ao período em que foi DADO, e um atendimento ao período em
 * que ABRIU: quem clicou no último dia e escreve amanhã aparece como clique sem
 * conversa por enquanto. A tela avisa isso.
 */
const FunilDeCliquesService = async ({ companyId, dateFrom, dateTo }: Request) => {
  const de = dateFrom ? inicioDoDia(dateFrom) : null;
  const ate = dateTo ? fimDoDia(dateTo) : null;

  const replacements = { companyId, de, ate };
  // O preview do WordPress é quem monta a página testando o botão, não um
  // visitante: na IBTECH foram 2 dos 34 primeiros cliques. Fica na tabela (o
  // código ainda é reconhecido se a mensagem chegar) e sai da conta.
  const cliquesNoPeriodo = `
    "companyId" = :companyId
    AND coalesce(page, '') !~ '[?&]preview(_id|_nonce)?='
    ${de ? 'AND "createdAt" >= :de' : ""}
    ${ate ? 'AND "createdAt" <= :ate' : ""}`;

  const [cliques] = await sequelize.query<any>(
    `SELECT count(*) AS total, count("ticketId") AS conversas, count(gclid) AS com_gclid
       FROM "LeadClicks" WHERE ${cliquesNoPeriodo}`,
    { replacements, type: QueryTypes.SELECT }
  );

  const porCampanha = await sequelize.query<any>(
    `SELECT coalesce(nullif("utmCampaign", ''), '(sem campanha)') AS campanha,
            count(*) AS cliques, count("ticketId") AS conversas, count(gclid) AS com_gclid
       FROM "LeadClicks" WHERE ${cliquesNoPeriodo}
      GROUP BY 1 ORDER BY 2 DESC LIMIT 15`,
    { replacements, type: QueryTypes.SELECT }
  );

  const [atend] = await sequelize.query<any>(
    `WITH t AS (
       SELECT id FROM "Tickets"
        WHERE "companyId" = :companyId AND NOT "importedHistory"
          ${de ? 'AND "createdAt" >= :de' : ""}
          ${ate ? 'AND "createdAt" <= :ate' : ""}
     )
     SELECT count(*) AS total,
       count(*) FILTER (WHERE lc."ticketId" IS NOT NULL) AS via_clique,
       count(*) FILTER (WHERE lc."ticketId" IS NULL AND r."ticketId" IS NOT NULL) AS meta_anuncio,
       count(*) FILTER (WHERE lc."ticketId" IS NULL AND r."ticketId" IS NULL
                          AND o."ticketId" IS NOT NULL AND o.plataforma = 'google') AS google_pela_frase,
       count(*) FILTER (WHERE lc."ticketId" IS NULL AND r."ticketId" IS NULL
                          AND o."ticketId" IS NOT NULL AND o.plataforma <> 'google') AS outra_origem,
       count(*) FILTER (WHERE lc."ticketId" IS NULL AND r."ticketId" IS NULL
                          AND o."ticketId" IS NULL) AS sem_origem
       FROM t
       LEFT JOIN (SELECT DISTINCT "ticketId" FROM "LeadClicks"
                   WHERE "companyId" = :companyId AND "ticketId" IS NOT NULL) lc ON lc."ticketId" = t.id
       LEFT JOIN "TicketOrigins" o ON o."ticketId" = t.id
       LEFT JOIN (SELECT DISTINCT "ticketId" FROM "TicketReferrals"
                   WHERE "companyId" = :companyId) r ON r."ticketId" = t.id`,
    { replacements, type: QueryTypes.SELECT }
  );

  const total = n(cliques?.total);
  const conversas = n(cliques?.conversas);

  return {
    periodo: { dateFrom: dateFrom || null, dateTo: dateTo || null },
    cliques: {
      total,
      comConversa: conversas,
      semConversa: total - conversas,
      comGclid: n(cliques?.com_gclid),
      // Nulo, e não 0%, quando ninguém clicou: zero afirmaria um fracasso.
      taxaDeConversa: total ? Math.round((conversas / total) * 1000) / 10 : null
    },
    porCampanha: porCampanha.map(c => ({
      campanha: c.campanha,
      cliques: n(c.cliques),
      conversas: n(c.conversas),
      comGclid: n(c.com_gclid),
      taxaDeConversa: n(c.cliques) ? Math.round((n(c.conversas) / n(c.cliques)) * 1000) / 10 : null
    })),
    atendimentos: {
      total: n(atend?.total),
      viaClique: n(atend?.via_clique),
      metaAnuncio: n(atend?.meta_anuncio),
      googlePelaFrase: n(atend?.google_pela_frase),
      outraOrigem: n(atend?.outra_origem),
      semOrigem: n(atend?.sem_origem)
    }
  };
};

export default FunilDeCliquesService;
