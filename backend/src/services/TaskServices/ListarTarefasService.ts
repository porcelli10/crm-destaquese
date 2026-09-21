import { Op, Sequelize, WhereOptions } from "sequelize";
import Task from "../../models/Task";
import { INCLUDES_DA_TAREFA } from "./comum";

export type EscopoDaLista = "minhas" | "todas";
export type SituacaoDaLista =
  | "pendentes"
  | "vencidas"
  | "hoje"
  | "concluidas"
  | "todas";

interface Request {
  companyId: number;
  actorId: number;
  escopo?: string;
  situacao?: string;
  ticketId?: number | string;
  contactId?: number | string;
  searchParam?: string;
  pageNumber?: number | string;
  pageSize?: number | string;
  /** O instante de referência — injetável só para teste. */
  agora?: Date;
}

interface Response {
  tasks: Task[];
  count: number;
  hasMore: boolean;
  pageSize: number;
}

const PAGINA_PADRAO = 30;
const PAGINA_MAXIMA = 100;

/** Meia-noite de HOJE e de AMANHÃ no fuso do Brasil, para o recorte "hoje". */
const janelaDeHoje = (agora: Date): { inicio: Date; fim: Date } => {
  // -03:00 cravado, como `periodoDoRelatorio` e `config/database`: o container
  // roda em UTC e, das 21h à meia-noite no Brasil, "hoje" já seria amanhã.
  const brasil = new Date(agora.getTime() - 3 * 60 * 60 * 1000);
  const inicio = new Date(
    Date.UTC(
      brasil.getUTCFullYear(),
      brasil.getUTCMonth(),
      brasil.getUTCDate(),
      3,
      0,
      0
    )
  );
  const fim = new Date(inicio.getTime() + 24 * 60 * 60 * 1000);
  return { inicio, fim };
};

/**
 * Monta o `where` da lista. Extraído para o teste conferir a régua sem
 * banco — valor de fora das listas cai no padrão, nunca em "todas".
 */
export const whereDaLista = ({
  companyId,
  actorId,
  escopo,
  situacao,
  ticketId,
  contactId,
  searchParam,
  agora = new Date()
}: Omit<Request, "pageNumber" | "pageSize">): WhereOptions => {
  const where: any = { companyId };

  // "Minhas" = sou o responsável OU criei e ela ainda não tem dono.
  if (escopo !== "todas") {
    where[Op.or] = [
      { userId: actorId },
      { userId: null, createdBy: actorId }
    ];
  }

  switch (situacao) {
    case "todas":
      break;
    case "concluidas":
      where.status = "concluida";
      break;
    case "vencidas":
      where.status = "pendente";
      where.dueAt = { [Op.lt]: agora };
      break;
    case "hoje": {
      const { inicio, fim } = janelaDeHoje(agora);
      where.status = "pendente";
      where.dueAt = { [Op.gte]: inicio, [Op.lt]: fim };
      break;
    }
    default:
      where.status = "pendente";
  }

  if (ticketId) where.ticketId = Number(ticketId);
  if (contactId) where.contactId = Number(contactId);

  const busca = String(searchParam || "").trim();
  if (busca) {
    where[Op.and] = [
      {
        [Op.or]: [
          { title: { [Op.iLike]: `%${busca}%` } },
          { description: { [Op.iLike]: `%${busca}%` } }
        ]
      }
    ];
  }

  return where;
};

/**
 * A lista da aba Tarefas (e a do painel ao lado da conversa, filtrada por
 * `ticketId`).
 *
 * Ordem: pendente com prazo mais próximo primeiro, sem prazo por último, e
 * concluída pela conclusão mais recente. `NULLS LAST` é explícito porque no
 * Postgres o `ASC` põe nulo no FIM só por padrão do `DESC` ser o inverso —
 * escrever evita depender disso.
 */
const ListarTarefasService = async ({
  companyId,
  actorId,
  escopo,
  situacao,
  ticketId,
  contactId,
  searchParam,
  pageNumber = 1,
  pageSize = PAGINA_PADRAO,
  agora = new Date()
}: Request): Promise<Response> => {
  const where = whereDaLista({
    companyId,
    actorId,
    escopo,
    situacao,
    ticketId,
    contactId,
    searchParam,
    agora
  });

  const tamanho = Math.min(
    PAGINA_MAXIMA,
    Math.max(1, Number(pageSize) || PAGINA_PADRAO)
  );
  const pagina = Math.max(1, Number(pageNumber) || 1);
  const offset = tamanho * (pagina - 1);

  const { count, rows } = await Task.findAndCountAll({
    where,
    include: INCLUDES_DA_TAREFA,
    distinct: true,
    limit: tamanho,
    offset,
    order: (
      situacao === "concluidas"
        ? [
            ["completedAt", "DESC"],
            ["id", "DESC"]
          ]
        : [
            // Pendente antes de concluída — alfabeticamente seria o contrário.
            Sequelize.literal(
              `CASE WHEN "Task"."status" = 'pendente' THEN 0 ELSE 1 END`
            ),
            Sequelize.literal('"Task"."dueAt" ASC NULLS LAST'),
            ["createdAt", "DESC"]
          ]) as any
  });

  return {
    tasks: rows,
    count,
    hasMore: count > offset + rows.length,
    pageSize: tamanho
  };
};

export default ListarTarefasService;
