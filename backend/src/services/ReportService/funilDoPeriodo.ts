import {
  COLUNAS_DE_FECHAMENTO_SQL,
  RESULTADO_SQL
} from "./fechamentoPorOrigem";
import { taxaDeAgendamento } from "./agendamento";

/**
 * O funil de COORTE do período (Fábio, 09/10/2026): dos atendimentos que
 * CHEGARAM no período, quantos agendaram, quantos fecharam, e quantos dos
 * agendados fecharam — não importa QUANDO agendaram ou fecharam.
 *
 * Substitui a "Taxa de fechamento" antiga no cartão. Aquela olhava quem teve
 * DESFECHO no período (qualquer data de chegada) e dividia ganhos por
 * ganhos + perdas: media a produtividade de baixa da equipe, e subia quando
 * ela só finalizava os bons e deixava os ruins em aberto. Na INFOLAN
 * (01–08/10) dizia 25,2% onde o funil diz 9,2%. Pra decidir mídia e julgar
 * atendimento, é o funil que responde.
 *
 * "Fechou" = card na coluna de fechamento do funil ("Serviço finalizado",
 * "Fechado"...) OU motivo de finalização Ganho. Motivo Perda explícito nunca
 * conta como fechado, mesmo com o card na coluna. Valor do ticket NÃO entra.
 *
 * Lê a CTE `agend` (a mesma régua do cartão de agendamento) e a `env` (canal
 * de resposta): as duas precisam vir ANTES desta na consulta. `soIa` = só a
 * FixIA respondeu (nenhuma mensagem de pessoa, celular ou CRM) — a mesma
 * régua do cartão "Só a FixIA respondeu", para a dica dizer até onde ela foi.
 */
export const funilCte = (base = "filtered", companyId = 0): string => `
    funil AS (
      SELECT f."id",
             coalesce(ag."agendou", false) AS agendou,
             ${RESULTADO_SQL("f", "cr")} AS motivo,
             (fc."ticketId" IS NOT NULL) AS "naColuna",
             (coalesce(e.celular, 0) = 0 AND coalesce(e.crm, 0) = 0 AND coalesce(e.ia, 0) > 0) AS "soIa"
        FROM ${base} f
        LEFT JOIN "TicketCloseReasons" cr ON cr."id" = f."closeReasonId"
        LEFT JOIN agend ag ON ag."ticketId" = f."id"
        LEFT JOIN env   e  ON e."ticketId"  = f."id"
        LEFT JOIN "Pipelines" p
          ON p."id" = coalesce(
               f."pipelineId",
               (SELECT pp."id" FROM "Pipelines" pp
                 WHERE pp."companyId" = ${Number(companyId)}
                 ORDER BY pp."position" ASC, pp."id" ASC
                 LIMIT 1))
        LEFT JOIN LATERAL (
          SELECT tt."ticketId" FROM "TicketTags" tt
           WHERE tt."ticketId" = f."id"
             AND tt."tagId" IN ${COLUNAS_DE_FECHAMENTO_SQL("f", companyId)}
           LIMIT 1
        ) fc ON TRUE
    )`;

/** A condição "fechou" sobre uma linha da CTE `funil`. */
export const FECHOU_SQL = (a = "a"): string =>
  `((${a}."naColuna" AND ${a}.motivo IS DISTINCT FROM 'perda') OR ${a}.motivo = 'ganho')`;

/** Termina SEM vírgula, como os outros `*Select` do módulo. */
export const funilSelect = (): string => `
      (SELECT json_build_object(
         'arrived',      count(*),
         'scheduled',    count(*) FILTER (WHERE a.agendou),
         'won',          count(*) FILTER (WHERE ${FECHOU_SQL("a")}),
         'wonScheduled', count(*) FILTER (WHERE a.agendou AND ${FECHOU_SQL("a")}),
         'wonByColumn',  count(*) FILTER (WHERE a."naColuna" AND a.motivo IS DISTINCT FROM 'ganho' AND a.motivo IS DISTINCT FROM 'perda'),
         'wonAiOnly',    count(*) FILTER (WHERE a."soIa" AND ${FECHOU_SQL("a")}),
         'lost',         count(*) FILTER (WHERE a.motivo = 'perda')
       ) FROM funil a) AS "funnel"`;

export interface FunilDoPeriodo {
  /** chegaram no período */
  arrived: number;
  /** dos que chegaram, agendaram (qualquer data) */
  scheduled: number;
  /** dos que chegaram, fecharam (coluna de fechamento ou motivo Ganho) */
  won: number;
  /** fecharam E tinham agendado */
  wonScheduled: number;
  /** fecharam só pela coluna, sem motivo */
  wonByColumn: number;
  /** fecharam sem nenhuma mensagem de pessoa (só a FixIA respondeu) */
  wonAiOnly: number;
  /** motivo Perda explícito */
  lost: number;
  /** scheduled ÷ arrived, em %, ou null sem chegada */
  scheduledRate: number | null;
  /** won ÷ arrived, em %, ou null */
  wonRate: number | null;
  /** wonScheduled ÷ scheduled, em %, ou null sem agendado */
  wonOfScheduledRate: number | null;
}

export const resumirFunil = (raw: any): FunilDoPeriodo | null => {
  if (!raw) return null;
  const n = (v: any) => Number(v || 0);
  const arrived = n(raw.arrived);
  const scheduled = n(raw.scheduled);
  const won = n(raw.won);
  const wonScheduled = n(raw.wonScheduled);
  return {
    arrived,
    scheduled,
    won,
    wonScheduled,
    wonByColumn: n(raw.wonByColumn),
    wonAiOnly: n(raw.wonAiOnly),
    lost: n(raw.lost),
    scheduledRate: taxaDeAgendamento(scheduled, arrived),
    wonRate: taxaDeAgendamento(won, arrived),
    wonOfScheduledRate: taxaDeAgendamento(wonScheduled, scheduled)
  };
};
