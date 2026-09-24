import { Op } from "sequelize";
import KanbanAutomationRun, {
  AcaoExecutada
} from "../../models/KanbanAutomationRun";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";

/**
 * As execuções de automação, para a gaveta aberta no cabeçalho da coluna.
 *
 * ## Os filtros, e por que cada um existe
 *
 * | filtro | responde |
 * |---|---|
 * | `tagId` | "o que rodou NESTA coluna?" — é como a gaveta abre |
 * | `automationId` | "e desta automação especificamente?" |
 * | `status` | "me mostra só o que falhou" |
 * | `from`/`to` | "o que rodou ontem?" |
 * | `searchParam` | achar o card de uma pessoa pelo nome ou número |
 *
 * O `status` é comparado contra uma **lista fechada**. Valor fora dela é
 * ignorado, nunca repassado — mesma régua dos status e das plataformas dos
 * Relatórios.
 *
 * ## A data cai no dia INTEIRO
 *
 * `from` e `to` chegam como `YYYY-MM-DD` de um seletor de data. `to` sem hora
 * significaria meia-noite, e o filtro "até hoje" descartaria tudo o que
 * aconteceu hoje — o defeito clássico deste tipo de tela. Por isso o `to` vira
 * o fim do dia.
 *
 * ## As ações voltam PARSEADAS
 *
 * A coluna é TEXT com um JSON dentro. Devolver a string obrigaria a tela a
 * fazer `JSON.parse` e a decidir o que fazer com um JSON corrompido — decisão
 * que não é dela. Aqui um JSON ilegível vira lista vazia, e a linha continua
 * legível (o status já diz o essencial).
 */

const POR_PAGINA = 20;

const STATUS_VALIDOS = ["sucesso", "falha", "parcial"];

interface Request {
  companyId: number;
  /** Só as execuções de UM atendimento (o histórico dentro do card). */
  ticketId?: string | number | null;
  tagId?: string | number | null;
  automationId?: string | number | null;
  status?: string | null;
  from?: string | null;
  to?: string | null;
  searchParam?: string | null;
  pageNumber?: string | number;
}

export interface ExecucaoNaTela {
  id: number;
  ticketId: number;
  uuid: string | null;
  contactName: string | null;
  contactNumber: string | null;
  automationId: number | null;
  automationName: string | null;
  tagId: number | null;
  columnName: string | null;
  event: string | null;
  status: string;
  acoes: AcaoExecutada[];
  createdAt: Date;
}

interface Response {
  runs: ExecucaoNaTela[];
  count: number;
  hasMore: boolean;
}

const inteiro = (v: unknown): number | null => {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
};

const lerAcoes = (bruto?: string | null): AcaoExecutada[] => {
  try {
    const lido = JSON.parse(bruto || "[]");
    return Array.isArray(lido) ? lido : [];
  } catch {
    // JSON ilegível não pode derrubar a listagem: o status já diz o essencial.
    return [];
  }
};

const ListAutomationRunsService = async ({
  companyId,
  tagId = null,
  automationId = null,
  status = null,
  from = null,
  to = null,
  searchParam = null,
  pageNumber = 1,
  ticketId = null
}: Request): Promise<Response> => {
  const pagina = inteiro(pageNumber) || 1;
  const offset = POR_PAGINA * (pagina - 1);

  const where: any = { companyId };

  // Por atendimento: o card mostra o que as automações fizeram com ESTE lead.
  const atendimento = inteiro(ticketId);
  if (atendimento) where.ticketId = atendimento;

  // "raia" = as execuções da raia "Em aberto": registradas com tagId NULO.
  const coluna = tagId === "raia" ? null : inteiro(tagId);
  if (tagId === "raia") where.tagId = null;
  else if (coluna) where.tagId = coluna;

  const automacao = inteiro(automationId);
  if (automacao) where.automationId = automacao;

  if (status && STATUS_VALIDOS.includes(status)) where.status = status;

  if (from || to) {
    where.createdAt = {};
    if (from) where.createdAt[Op.gte] = new Date(`${from}T00:00:00`);
    // Fim do dia: sem isto, "até hoje" descartaria tudo o que rodou hoje.
    if (to) where.createdAt[Op.lte] = new Date(`${to}T23:59:59.999`);
  }

  /*
   * A busca é por CONTATO, e por isso mora no include — não há nome nem número
   * na linha da execução. `required: true` quando há busca, para o filtro
   * valer; sem busca ele fica `false`, senão uma execução cujo ticket perdeu o
   * contato sumiria da lista sem explicação.
   */
  const busca = String(searchParam || "").trim();
  const ondeContato = busca
    ? {
        [Op.or]: [
          { name: { [Op.iLike]: `%${busca}%` } },
          { number: { [Op.iLike]: `%${busca}%` } }
        ]
      }
    : undefined;

  const { count, rows } = await KanbanAutomationRun.findAndCountAll({
    where,
    include: [
      {
        model: Ticket,
        attributes: ["id", "uuid"],
        required: Boolean(busca),
        include: [
          {
            model: Contact,
            as: "contact",
            attributes: ["id", "name", "number"],
            required: Boolean(busca),
            where: ondeContato
          }
        ]
      }
    ],
    order: [["createdAt", "DESC"]],
    limit: POR_PAGINA,
    offset,
    distinct: true
  });

  const runs: ExecucaoNaTela[] = rows.map(r => {
    const ticket = (r as any).ticket;
    return {
      id: r.id,
      ticketId: r.ticketId,
      uuid: ticket?.uuid ?? null,
      contactName: ticket?.contact?.name ?? null,
      contactNumber: ticket?.contact?.number ?? null,
      automationId: r.automationId ?? null,
      automationName: r.automationName ?? null,
      tagId: r.tagId ?? null,
      columnName: r.columnName ?? null,
      event: r.event ?? null,
      status: r.status,
      acoes: lerAcoes(r.actions),
      createdAt: r.createdAt
    };
  });

  return { runs, count, hasMore: count > offset + runs.length };
};

export default ListAutomationRunsService;
