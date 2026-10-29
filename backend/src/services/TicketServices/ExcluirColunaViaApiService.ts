import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import DeleteService from "../TagServices/DeleteService";
import AcaoEmLoteNoKanbanService, { ResultadoDoLote } from "./AcaoEmLoteNoKanbanService";
import { empresaDaConexao, funilDaEmpresa, colunaPorNome } from "./ConfigurarFunilViaApiService";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";

/*
 * EXCLUIR coluna pela API externa (token da conexão) — pedido do Fábio em 29/10/2026, ao enxugar o funil do RC Tech:
 * o painel só deixa admin logado apagar coluna, e o Rafael/o agente só têm o token. Mesmas guardas do painel, porque
 * a exclusão É o `DeleteService` dele: "Suporte" não sai e coluna com card não sai.
 *
 * `moveTo` é o atalho para a coluna cheia: os cards vão antes, um a um, pela `AcaoEmLoteNoKanbanService` (o mesmo
 * caminho do arrastar — linha do tempo, automação de saída/entrada, agente retomado se a coluna o segurava). Se UM
 * card falhar, a coluna fica: apagar com card dentro jogaria esse card na raia sem registro nenhum.
 */

const NOME_PADRAO_DA_RAIA = "Em aberto";

export interface ExcluirColunaRequest {
  whatsappId: number;
  /** nome da coluna (sem diferença de maiúsculas) — ou `tagId` */
  column?: string;
  tagId?: number | string;
  pipelineId?: number;
  /** coluna para onde vão os cards antes; o nome da raia padrão ("Em aberto") também vale */
  moveTo?: string;
}

export interface ExcluirColunaResultado {
  companyId: number;
  coluna: { id: number; name: string };
  destino: string | null;
  cards: number;
  lote: ResultadoDoLote | null;
}

export async function ExcluirColunaViaApi({ whatsappId, column, tagId, pipelineId, moveTo }: ExcluirColunaRequest): Promise<ExcluirColunaResultado> {
  const { companyId } = await empresaDaConexao(whatsappId);
  const funil = await funilDaEmpresa(companyId, whatsappId, pipelineId);

  const nome = String(column || "").trim();
  if (!nome && !tagId) throw new AppError("Informe a coluna (column ou tagId)", 400);
  const coluna = tagId
    ? await Tag.findOne({ where: { id: Number(tagId), companyId, kanban: 1, pipelineId: funil.id } })
    : await colunaPorNome(companyId, funil.id, nome);
  if (!coluna) throw new AppError("Coluna não encontrada neste funil", 404);

  const vinculos = await TicketTag.findAll({ where: { tagId: coluna.id }, attributes: ["ticketId"], raw: true });
  const ticketIds = vinculos.map(v => Number(v.ticketId));

  let destino: string | null = null;
  let lote: ResultadoDoLote | null = null;
  if (ticketIds.length) {
    const alvo = String(moveTo || "").trim();
    if (!alvo) {
      throw new AppError(`Esta coluna ainda tem ${ticketIds.length} card(s). Informe moveTo ou mova-os antes de excluir.`, 409);
    }
    const nomeDaRaia = funil.defaultLaneName || NOME_PADRAO_DA_RAIA;
    let destinoId: number | null = null;
    if (alvo.toLowerCase() === String(nomeDaRaia).toLowerCase()) {
      destino = nomeDaRaia;
    } else {
      const col = await colunaPorNome(companyId, funil.id, alvo);
      if (!col) throw new AppError(`Coluna de destino "${alvo}" não encontrada neste funil`, 404);
      if (col.id === coluna.id) throw new AppError("O destino é a própria coluna que vai ser excluída", 400);
      destinoId = col.id;
      destino = col.name;
    }
    lote = await AcaoEmLoteNoKanbanService({ companyId, actionUserId: null, acao: "mover", ticketIds, tagId: destinoId });
    if (lote.falhas.length) {
      logger.warn(`[kanban-api] conexão ${whatsappId}: coluna "${coluna.name}" NÃO excluída — ${lote.falhas.length} card(s) não saíram`);
      throw new AppError(
        `Coluna não excluída: ${lote.falhas.length} de ${ticketIds.length} card(s) não foram para "${destino}" (${lote.falhas
          .slice(0, 5)
          .map(f => `${f.ticketId}: ${f.motivo}`)
          .join("; ")})`,
        409
      );
    }
  }

  await DeleteService(coluna.id, companyId);
  try {
    getIO().to(`company-${companyId}-mainchannel`).emit("tag", { action: "delete", tagId: coluna.id });
  } catch (e) {
    logger.warn(`[kanban-api] socket após excluir coluna: ${e instanceof Error ? e.message : e}`);
  }
  logger.info(
    `[kanban-api] conexão ${whatsappId} excluiu a coluna "${coluna.name}" (tag ${coluna.id}, funil ${funil.id})${
      ticketIds.length ? ` — ${ticketIds.length} card(s) para "${destino}"` : ""
    }`
  );
  return { companyId, coluna: { id: coluna.id, name: coluna.name }, destino, cards: ticketIds.length, lote };
}
