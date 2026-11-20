import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import User from "../../models/User";
import { EH_COLUNA_DE_FECHAMENTO } from "../ReportService/fechamentoPorOrigem";
import { EH_COLUNA_DE_AGENDAMENTO_TAG } from "../ReportService/agendamento";
import { filtroDosParados } from "./ColunasParadasDoKanbanService";
import {
  AvisoDeCards,
  CardParadoComDono,
  DestinoDoFunil,
  MAX_CARDS_NO_AVISO,
  lerColunasIgnoradas,
  lerLimiarDeDias,
  montarAvisosDeCards
} from "../../helpers/lembreteDoKanban";

/**
 * O lembrete do Kanban EM CARDS (2026-11-20) — o I/O. A regra está em
 * `helpers/lembreteDoKanban` (`montarAvisosDeCards`).
 *
 * ## UMA consulta por empresa, não uma por pessoa
 *
 * O aviso é pessoal, mas a consulta é da empresa: a janela devolve os
 * `MAX_CARDS_NO_AVISO` cards mais antigos DE CADA dono e o total de cada um.
 * O job das 17h já passa pelas empresas em série; com isto o banco recebe o
 * mesmo número de consultas de antes, e cada navegador recebe o aviso pronto
 * pela sala `user-<id>` — ninguém consulta nada às 17h.
 *
 * ## A régua é a do resumo
 *
 * `filtroDosParados` é o mesmo do resumo por coluna e do destaque no quadro:
 * limiar da empresa, colunas ignoradas, fechamento e perda de fora. A única
 * diferença é o "ainda negociando" (`snoozed` vigente) e o "não fazer nada"
 * (`ignored`), que só valem aqui. O `ignored` vale enquanto o card estiver na
 * coluna em que foi marcado: mudou de coluna, o `TicketTags` é novo e o card
 * volta a contar se parar de novo.
 *
 * Nenhum `::` no SQL: o Sequelize lê `:nome` como parâmetro.
 */
export const CardsParadosComDonoService = async (
  companyId: number,
  limiarDias: number,
  agora: number = Date.now(),
  ignoradas: number[] = []
): Promise<CardParadoComDono[]> => {
  const limite = new Date(agora - limiarDias * 24 * 60 * 60 * 1000);
  const linhas = await sequelize.query<any>(
    `SELECT x."ticketId", x."uuid", x."userId", x."nome", x."numero",
            x."tagId", x."coluna", x."pipelineId", x."entrouEm", x."total"
       FROM (
         SELECT t."id" AS "ticketId",
                t."uuid" AS "uuid",
                t."userId" AS "userId",
                c."name" AS "nome",
                c."number" AS "numero",
                tg."id" AS "tagId",
                tg."name" AS "coluna",
                tg."pipelineId" AS "pipelineId",
                tt."createdAt" AS "entrouEm",
                CAST(count(*) OVER (PARTITION BY COALESCE(t."userId", 0)) AS integer) AS "total",
                row_number() OVER (
                  PARTITION BY COALESCE(t."userId", 0)
                  ORDER BY tt."createdAt", t."id"
                ) AS "ordem"
           FROM "TicketTags" tt
           JOIN "Tags" tg ON tg."id" = tt."tagId"
           JOIN "Tickets" t ON t."id" = tt."ticketId"
           LEFT JOIN "Contacts" c ON c."id" = t."contactId"
           LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
          ${filtroDosParados(ignoradas)}
            AND NOT EXISTS (
              SELECT 1 FROM "KanbanReminderEvents" e
               WHERE e."ticketId" = t."id"
                 AND (
                   (e."type" = 'snoozed' AND e."until" > :agora)
                   OR (e."type" = 'ignored' AND e."createdAt" >= tt."createdAt")
                 )
            )
       ) x
      WHERE x."ordem" <= :max
      ORDER BY x."userId", x."ordem"`,
    {
      replacements: {
        companyId,
        limite,
        ignoradas,
        agora: new Date(agora),
        max: MAX_CARDS_NO_AVISO
      },
      type: QueryTypes.SELECT
    }
  );
  return linhas as CardParadoComDono[];
};

/**
 * As colunas do Kanban da empresa com o papel que interessa aos botões:
 * agendado, fechamento ou perda — pelo papel declarado e, sem ele, pelo nome,
 * com as MESMAS expressões dos relatórios. Perda é testada primeiro: "fechado
 * sem venda" com papel 'lost' nunca é fechamento.
 */
export const DestinosDoFunilService = async (
  companyId: number
): Promise<DestinoDoFunil[]> => {
  const linhas = await sequelize.query<any>(
    `SELECT tg."id" AS "tagId",
            tg."name" AS "nome",
            tg."pipelineId" AS "pipelineId",
            CASE
              WHEN tg."papel" = 'lost'
                OR (tg."papel" IS NULL AND lower(btrim(tg."name")) ~ '(perdid|cancelad|desist)')
                THEN 'lost'
              WHEN ${EH_COLUNA_DE_FECHAMENTO("tg", "p")} THEN 'closed'
              WHEN ${EH_COLUNA_DE_AGENDAMENTO_TAG("tg")} THEN 'scheduled'
            END AS "papel"
       FROM "Tags" tg
       LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
      WHERE tg."companyId" = :companyId
        AND tg."kanban" = 1
      ORDER BY tg."position", tg."id"`,
    { replacements: { companyId }, type: QueryTypes.SELECT }
  );
  return (linhas as DestinoDoFunil[]).filter(l => l.papel);
};

interface Entrada {
  companyId: number;
  limiarBruto?: string | null;
  ignoradasBruto?: string | null;
  agora?: number;
}

/**
 * Os avisos da empresa, um por pessoa. Mapa vazio = ninguém tem card parado
 * (e as outras duas consultas nem rodam).
 */
const AvisosDeCardsDaEmpresaService = async ({
  companyId,
  limiarBruto,
  ignoradasBruto,
  agora = Date.now()
}: Entrada): Promise<Map<number, AvisoDeCards>> => {
  const cards = await CardsParadosComDonoService(
    companyId,
    lerLimiarDeDias(limiarBruto),
    agora,
    lerColunasIgnoradas(ignoradasBruto)
  );
  if (!cards.length) return new Map();

  const destinos = await DestinosDoFunilService(companyId);
  const usuarios = await User.findAll({
    where: { companyId },
    attributes: ["id", "name", "profile"]
  });

  return montarAvisosDeCards(
    cards,
    destinos,
    usuarios.map(u => ({ id: u.id, name: u.name, profile: u.profile })),
    agora
  );
};

export default AvisosDeCardsDaEmpresaService;
