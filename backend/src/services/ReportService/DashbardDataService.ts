/* eslint-disable import/no-extraneous-dependencies */
/* eslint-disable camelcase */
import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import { messageTimesCtes, messageTimesSelect } from "./messageTimes";

export interface DashboardData {
  counters: any;
  attendants: [];
}

export interface Params {
  days?: number;
  date_from?: string;
  date_to?: string;
}

const isDate = (value: any): boolean =>
  typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);

export default async function DashboardDataService(
  companyId: string | number,
  params: Params
): Promise<DashboardData> {
  /**
   * O período corta pela ABERTURA do ticket.
   *
   * Antes cortava por `tt."queuedAt"` (início) e `tt."finishedAt"` (fim), e as
   * duas colunas estão praticamente vazias nesta operação: na conferência de
   * 2026-07-30, 2 de 408 trakings tinham `queuedAt` e 14 tinham `finishedAt`.
   * O efeito era o filtro descartar quase tudo — abrindo o painel no mês
   * corrente, "finalizados" caía de 14 para 2 e os dois tempos vinham nulos,
   * que a tela mostrava como "00h 00m".
   *
   * Vai como literal, e não como replacement `?`, porque a mesma condição
   * precisa entrar em dois pontos da consulta e a ordem posicional dos `?`
   * não sobreviveria a isso. Os valores são validados antes.
   */
  const periodSql = (alias: string): string => {
    const col = `${alias}."createdAt"`;
    const parts: string[] = [];

    if (params.days !== undefined && params.days !== null) {
      const days = parseInt(`${params.days}`.replace(/\D/g, ""), 10);
      if (Number.isInteger(days) && days > 0) {
        parts.push(`and ${col} >= (now() - interval '${days} days')`);
      }
    }
    if (isDate(params.date_from)) {
      parts.push(`and ${col} >= '${params.date_from} 00:00:00-03:00'`);
    }
    if (isDate(params.date_to)) {
      parts.push(`and ${col} <= '${params.date_to} 23:59:59.999-03:00'`);
    }

    return parts.join(" ");
  };

  const query = `
    with
    -- Os tickets do período, para os tempos medidos por mensagem. Corta por
    -- t."createdAt" porque é a única data que sempre existe — ver o comentário
    -- do filtro, no fim deste arquivo.
    filtered as (
      select t."id", t."createdAt"
      from "Tickets" t
      where t."companyId" = ${Number(companyId)} and t."importedHistory" = false ${periodSql("t")}
    ),
    ${messageTimesCtes("filtered", Number(companyId))},
    traking as (
      select
        c.name "companyName",
        u.name "userName",
        u.online "userOnline",
        w.name "whatsappName",
        ct.name "contactName",
        ct.number "contactNumber",
        (tt."finishedAt" is not null) "finished",
        (tt."userId" is null and tt."finishedAt" is null) "pending",
        coalesce((
          (date_part('day', age(coalesce(tt."ratingAt", tt."finishedAt") , tt."startedAt")) * 24 * 60) +
          (date_part('hour', age(coalesce(tt."ratingAt", tt."finishedAt"), tt."startedAt")) * 60) +
          (date_part('minutes', age(coalesce(tt."ratingAt", tt."finishedAt"), tt."startedAt")))
        ), 0) "supportTime",
        coalesce((
          (date_part('day', age(tt."startedAt", tt."queuedAt")) * 24 * 60) +
          (date_part('hour', age(tt."startedAt", tt."queuedAt")) * 60) +
          (date_part('minutes', age(tt."startedAt", tt."queuedAt")))
        ), 0) "waitTime",
        t.status,
        tt.*,
        ct."id" "contactId"
      from "TicketTraking" tt
      left join "Companies" c on c.id = tt."companyId"
      left join "Users" u on u.id = tt."userId"
      left join "Whatsapps" w on w.id = tt."whatsappId"
      left join "Tickets" t on t.id = tt."ticketId"
      left join "Contacts" ct on ct.id = t."contactId"
      -- filterPeriod
    ),
    counters as (
      select
${messageTimesSelect()},
        -- Herdados do TicketTraking. Não são exibidos desde 2026-07-30: nesta
        -- operação a IA atende e o traking fica vazio, então "waitTime" é
        -- sempre nulo e "supportTime" descreve ~3% dos atendimentos. Ficam no
        -- retorno porque a tabela de atendentes usa a mesma CTE.
        (select avg("supportTime") from traking where "supportTime" > 0) "avgSupportTime",
        (select avg("waitTime") from traking where "waitTime" > 0) "avgWaitTime",
        (
          select count(distinct "id")
          from "Tickets"
          where status like 'open' and "companyId" = ?
        ) "supportHappening",
        (
          select count(distinct "id")
          from "Tickets"
          where status like 'pending' and "companyId" = ?
        ) "supportPending",
        (select count(id) from traking where finished) "supportFinished",
        (
          select count(leads.id) from (
            select
              ct1.id,
              count(tt1.id) total
            from traking tt1
            left join "Tickets" t1 on t1.id = tt1."ticketId"
            left join "Contacts" ct1 on ct1.id = t1."contactId"
            group by 1
            having count(tt1.id) = 1
          ) leads
        ) "leads"
    ),
    attedants as (
      select
        u.id,
        u.name,
        coalesce(att."avgSupportTime", 0) "avgSupportTime",
        att.tickets,
        att.rating,
        att.online
      from "Users" u
      left join (
        select
          u1.id,
          u1."name",
          u1."online",
          avg(t."supportTime") "avgSupportTime",
          count(t."id") tickets,
          coalesce(avg(ur.rate), 0) rating
        from "Users" u1
        left join traking t on t."userId" = u1.id
        left join "UserRatings" ur on ur."userId" = t."userId" and ur."createdAt"::date = t."finishedAt"::date
        group by 1, 2
      ) att on att.id = u.id
      where u."companyId" = ?
      order by att.name
    )
    select
      (select coalesce(jsonb_build_object('counters', c.*)->>'counters', '{}')::jsonb from counters c) counters,
      (select coalesce(json_agg(a.*), '[]')::jsonb from attedants a) attendants;
  `;

  // Mesma condição de período da CTE `filtered`, agora sobre o ticket do join
  // (`t`) e não sobre as datas do traking.
  const where = `where tt."companyId" = ${Number(companyId)} and t."importedHistory" = false ${periodSql("t")}`;

  const replacements: any[] = [companyId, companyId, companyId];

  const finalQuery = query.replace("-- filterPeriod", where);

  const responseData: DashboardData = await sequelize.query(finalQuery, {
    replacements,
    type: QueryTypes.SELECT,
    plain: true
  });

  return responseData;
}
