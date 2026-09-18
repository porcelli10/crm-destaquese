import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import { pipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import ExecuteAutomationActionsService from "./ExecuteAutomationActionsService";
import { resolveActionsForEvent, EVENTO_RETROATIVO } from "./acoesDaAutomacao";
import { adiarParaExpediente } from "./AdiarParaExpedienteService";

// O rótulo mora em `acoesDaAutomacao` (o adiamento também precisa dele).
export { EVENTO_RETROATIVO };

/**
 * Teto por rodada. É o mesmo do lote do Kanban, e pelo mesmo motivo: acima
 * disso não é "aplicar a automação aos cards da coluna", é uma campanha — e
 * cada card pode custar um template cobrado pela Meta.
 */
export const TETO_RETROATIVO = 500;

/** Só o que ainda está em atendimento. Ver `cardsDaColuna`. */
const STATUS_ELEGIVEIS = ["open", "pending"];

export interface AlcanceRetroativo {
  /** Quantos cards vão receber a automação. */
  elegiveis: number;
  /** Quantos estão na coluna mas ficam de fora por estarem encerrados. */
  encerrados: number;
  /** Quantos ficam de fora pelo teto. */
  acimaDoTeto: number;
}

/**
 * Os cards que estão HOJE na coluna — ou na raia "Em aberto" do funil.
 *
 * Só `open` e `pending`, e isso é a decisão que separa esta função de um
 * disparo em massa: a coluna padrão da IBTECH tem 5.502 atendimentos
 * `closed` (medido em 2026-08-18). Uma automação de template aplicada
 * "retroativamente" ali mandaria mensagem para 5.502 conversas encerradas —
 * conversa iniciada pela empresa, cobrada, para gente que fechou meses atrás.
 * O encerrado não está esperando nada; se voltar a escrever, reabre e entra
 * na coluna pelo caminho normal.
 *
 * Para a raia, "sem coluna" é não ter NENHUMA etiqueta de Kanban — a mesma
 * régua que o quadro usa para montar a `lane0`.
 */
export const cardsDaColuna = async (
  companyId: number,
  tagId: number | null,
  pipelineId: number | null
): Promise<{ ids: number[]; encerrados: number }> => {
  let candidatos: number[] = [];

  if (tagId !== null) {
    const vinculos = await TicketTag.findAll({
      where: { tagId },
      attributes: ["ticketId"]
    });
    candidatos = vinculos.map(v => v.ticketId);
  } else {
    if (!pipelineId) return { ids: [], encerrados: 0 };
    const padrao = await pipelinePadrao(companyId);
    // `pipelineId` nulo no ticket quer dizer "o padrão da empresa" — a mesma
    // régua do `ListTicketsServiceKanban`.
    const doFunil = await Ticket.findAll({
      where: {
        companyId,
        ...(padrao?.id === pipelineId
          ? { [Op.or]: [{ pipelineId }, { pipelineId: null }] }
          : { pipelineId })
      },
      attributes: ["id"]
    });
    const idsDoFunil = doFunil.map(t => t.id);
    if (!idsDoFunil.length) return { ids: [], encerrados: 0 };

    const colunas = await Tag.findAll({
      where: { companyId, kanban: 1 },
      attributes: ["id"]
    });
    const idsDeColuna = colunas.map(c => c.id);
    const emColuna = idsDeColuna.length
      ? await TicketTag.findAll({
          where: {
            ticketId: { [Op.in]: idsDoFunil },
            tagId: { [Op.in]: idsDeColuna }
          },
          attributes: ["ticketId"]
        })
      : [];
    const comColuna = new Set(emColuna.map(v => v.ticketId));
    candidatos = idsDoFunil.filter(id => !comColuna.has(id));
  }

  if (!candidatos.length) return { ids: [], encerrados: 0 };

  // O `companyId` entra na busca: um `tagId` de outra empresa não pode
  // enxergar atendimento nenhum daqui.
  const tickets = await Ticket.findAll({
    where: {
      id: { [Op.in]: candidatos },
      companyId,
      isGroup: { [Op.not]: true }
    },
    attributes: ["id", "status"],
    order: [["updatedAt", "DESC"]]
  });

  const ids = tickets
    .filter(t => STATUS_ELEGIVEIS.includes(t.status))
    .map(t => t.id);

  return { ids, encerrados: tickets.length - ids.length };
};

export const alcanceRetroativo = async (
  companyId: number,
  tagId: number | null,
  pipelineId: number | null
): Promise<AlcanceRetroativo> => {
  const { ids, encerrados } = await cardsDaColuna(companyId, tagId, pipelineId);
  return {
    elegiveis: Math.min(ids.length, TETO_RETROATIVO),
    encerrados,
    acimaDoTeto: Math.max(0, ids.length - TETO_RETROATIVO)
  };
};

interface Request {
  automationId: number;
  companyId: number;
  actionUserId?: number | null;
}

export interface ResultadoRetroativo extends AlcanceRetroativo {
  /** Quantos de fato passaram pelo executor (ele não lança; o registro diz o resto). */
  executados: number;
}

/**
 * Roda uma automação de ENTRADA nos cards que já estão na coluna dela.
 *
 * ## Por que existe
 *
 * O interruptor "Executar retroativamente" do builder existia desde
 * 2026-07-09 gravando `settings.retroactive`, e nenhuma linha do backend lia
 * — o mesmo defeito do "Intervalo entre Execuções", que saiu em 2026-09-17.
 * Quem criava a automação numa coluna já cheia esperava os cards de lá serem
 * alcançados, e nada acontecia, sem erro em lugar nenhum.
 *
 * ## É uma AÇÃO, não uma configuração
 *
 * Roda UMA vez, agora, para quem já está na coluna. Não fica ligada: uma
 * automação que reexecutasse nos cards antigos a cada salvar mandaria o
 * mesmo template duas vezes para o mesmo cliente na segunda edição. O
 * interruptor da tela vale para o salvar em que foi marcado, e a resposta diz
 * quantos foram alcançados.
 *
 * ## Em SÉRIE, e pelo executor de sempre
 *
 * Cada card passa pelo `ExecuteAutomationActionsService`, com o registro de
 * execução e o gatilho `retroactive` — é na gaveta de execuções que se vai
 * olhar "por que este cliente recebeu isso". Em série porque as ações mandam
 * template e emitem socket para todo mundo com o quadro aberto; 200 em
 * paralelo seriam 200 templates no mesmo segundo.
 *
 * Nunca lança depois de começar: uma falha num card é registrada pela
 * execução dele, e os outros seguem.
 */
/**
 * Roda uma lista de ações nos cards que estão HOJE na coluna da automação —
 * o núcleo comum do retroativo e da execução recorrente. Quem chama diz qual
 * `event` fica registrado; a régua de quem entra (`cardsDaColuna`), o teto, a
 * série, o adiamento para o expediente e o executor são os mesmos.
 */
export const executarNosCardsDaColuna = async ({
  auto,
  actions,
  companyId,
  event,
  actionUserId = null
}: {
  auto: KanbanAutomation;
  actions: any[];
  companyId: number;
  event: string;
  actionUserId?: number | null;
}): Promise<ResultadoRetroativo> => {
  const { ids, encerrados } = await cardsDaColuna(
    companyId,
    auto.tagId ?? null,
    (auto as any).pipelineId ?? null
  );
  const alvo = ids.slice(0, TETO_RETROATIVO);

  logger.info(
    `[KanbanAutomation] ${event}: automação ${auto.id} ("${auto.name}") em ${alvo.length} cards (empresa ${companyId}, ${encerrados} encerrados de fora)`
  );

  let executados = 0;
  for (const ticketId of alvo) {
    try {
      // Fora do expediente (se a automação pede para respeitá-lo), o card vai
      // para a fila e conta como executado: a execução VAI acontecer, na
      // abertura — ver AdiarParaExpedienteService.
      // eslint-disable-next-line no-await-in-loop
      if (
        await adiarParaExpediente({
          auto,
          ticketId,
          companyId,
          event,
          actionUserId
        })
      ) {
        executados += 1;
        continue;
      }
      // eslint-disable-next-line no-await-in-loop
      await ExecuteAutomationActionsService(actions, ticketId, companyId, {
        automacao: auto.name,
        coluna: (auto as any).tag?.name ?? null,
        actionUserId,
        automationId: auto.id,
        tagId: auto.tagId ?? null,
        event
      });
      executados += 1;
    } catch (err: any) {
      logger.error(
        `[KanbanAutomation] ${event}: automação ${auto.id} falhou no ticket ${ticketId}: ${err?.message || err}`
      );
    }
  }

  return {
    elegiveis: alvo.length,
    encerrados,
    acimaDoTeto: Math.max(0, ids.length - TETO_RETROATIVO),
    executados
  };
};

const ExecutarRetroativamenteService = async ({
  automationId,
  companyId,
  actionUserId = null
}: Request): Promise<ResultadoRetroativo> => {
  const auto = await KanbanAutomation.findOne({
    where: { id: automationId, companyId },
    include: [{ model: Tag, attributes: ["id", "name"], required: false }]
  });
  if (!auto) throw new AppError("ERR_NO_AUTOMATION_FOUND", 404);

  const actions = resolveActionsForEvent(auto, "on_enter");
  if (!actions) {
    throw new AppError("ERR_AUTOMATION_NOT_ON_ENTER", 400);
  }

  return executarNosCardsDaColuna({
    auto,
    actions,
    companyId,
    event: EVENTO_RETROATIVO,
    actionUserId
  });
};

export default ExecutarRetroativamenteService;
