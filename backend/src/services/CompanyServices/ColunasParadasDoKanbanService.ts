import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import { EH_COLUNA_DE_FECHAMENTO } from "../ReportService/fechamentoPorOrigem";
import { ColunaParada } from "../../helpers/lembreteDoKanban";


/**
 * O recorte de "card parado", numa implementação só — usada pelo resumo do
 * popup e pela lista de cards que o Kanban destaca. Duas réguas diriam
 * "16 parados" no aviso e destacariam 14 no quadro.
 */
export const filtroDosParados = (ignoradas: number[]): string => `      WHERE tg."companyId" = :companyId
        AND tg."kanban" = 1
        AND t."companyId" = :companyId
        AND tt."createdAt" <= :limite
        AND NOT COALESCE(t."importedHistory", false)
        AND NOT COALESCE(t."isGroup", false)
        AND tg."papel" IS DISTINCT FROM 'lost'
        AND NOT (tg."papel" IS NULL AND lower(btrim(tg."name")) ~ '(perdid|cancelad|desist)')
        AND NOT COALESCE(${EH_COLUNA_DE_FECHAMENTO("tg", "p")}, false)
        ${ignoradas.length ? 'AND tg."id" NOT IN (:ignoradas)' : ""}`;

/**
 * As colunas do Kanban com cards parados há mais de `limiarDias`, para o
 * lembrete diário.
 *
 * - **"Parado" é o tempo NA COLUNA** (`TicketTags.createdAt`, o carimbo de
 *   entrada — mover o card apaga a linha e cria outra), não a inatividade da
 *   conversa. É a mesma medida do gatilho "Tempo na Coluna".
 * - **Colunas de fechamento e de perda ficam de fora**: card em "Fechado" ou
 *   "Perdido" está no fim do funil, e acumula ali para sempre por desenho.
 *   Fechamento é a régua comum (`EH_COLUNA_DE_FECHAMENTO`); perda é o papel
 *   `lost` ou, sem papel, o nome.
 * - **Qualquer situação do atendimento conta**, inclusive encerrado: o card
 *   continua parado no quadro numa etapa que não é a dele, e mover resolve.
 * - **As colunas que a empresa marcou como ignoradas saem** — onde o card
 *   fica parado por desenho ("Ativo", "Inativo +12 meses").
 * - **Fora: histórico importado e grupo.** A raia "Em aberto" não tem linha
 *   em `TicketTags` e não entra.
 * - `CAST(... AS integer)`, nunca `::int`: o `::` esbarra no `:nome` das
 *   replacements do Sequelize.
 * - `jaEstavam` = entrou antes de `ultimoEnvio − limiar`: já estava parado
 *   quando o aviso anterior saiu. Sem aviso anterior, zero.
 */
const ColunasParadasDoKanbanService = async (
  companyId: number,
  limiarDias: number,
  ultimoEnvio: Date | null,
  agora: number = Date.now(),
  ignoradas: number[] = []
): Promise<ColunaParada[]> => {
  const dia = 24 * 60 * 60 * 1000;
  const limite = new Date(agora - limiarDias * dia);
  const limiteAnterior = ultimoEnvio
    ? new Date(ultimoEnvio.getTime() - limiarDias * dia)
    : new Date(0);

  const linhas = await sequelize.query<any>(
    `SELECT tg."name" AS "coluna",
            CAST(count(*) AS integer) AS "total",
            min(tt."createdAt") AS "maisAntigoEm",
            CAST(count(*) FILTER (WHERE tt."createdAt" <= :limiteAnterior) AS integer) AS "jaEstavam"
       FROM "TicketTags" tt
       JOIN "Tags" tg ON tg."id" = tt."tagId"
       JOIN "Tickets" t ON t."id" = tt."ticketId"
       LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
      ${filtroDosParados(ignoradas)}
      GROUP BY tg."id", tg."name"`,
    {
      replacements: { companyId, limite, limiteAnterior, ignoradas },
      type: QueryTypes.SELECT
    }
  );

  return linhas as ColunaParada[];
};

export interface CardParado {
  ticketId: number;
  tagId: number;
  coluna: string;
  entrouEm: Date | string;
}

/** Teto da lista de destaque: acima disso é migração, não lembrete. */
export const MAX_CARDS_DESTACADOS = 5000;

/** Os cards parados, um por linha, para o Kanban destacar. */
export const CardsParadosDoKanbanService = async (
  companyId: number,
  limiarDias: number,
  agora: number = Date.now(),
  ignoradas: number[] = []
): Promise<CardParado[]> => {
  const limite = new Date(agora - limiarDias * 24 * 60 * 60 * 1000);
  const linhas = await sequelize.query<any>(
    `SELECT tt."ticketId" AS "ticketId",
            tg."id" AS "tagId",
            tg."name" AS "coluna",
            tt."createdAt" AS "entrouEm"
       FROM "TicketTags" tt
       JOIN "Tags" tg ON tg."id" = tt."tagId"
       JOIN "Tickets" t ON t."id" = tt."ticketId"
       LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
      ${filtroDosParados(ignoradas)}
      ORDER BY tt."createdAt"
      LIMIT ${MAX_CARDS_DESTACADOS}`,
    {
      replacements: { companyId, limite, ignoradas },
      type: QueryTypes.SELECT
    }
  );
  return linhas as CardParado[];
};

export default ColunasParadasDoKanbanService;
