import AppError from "../../errors/AppError";
import sequelize from "../../database";
import SincronizarCaixaDoCardService from "../FinancialServices/SincronizarCaixaDoCardService";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import SetTicketKanbanColumnService from "./SetTicketKanbanColumnService";
import RunEnterAutomationsService from "../KanbanAutomationServices/RunEnterAutomationsService";
import { getClosedTagId } from "../../helpers/KanbanClosedColumn";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import TicketValueHistory from "../../models/TicketValueHistory";
import { dataDaVenda } from "../../helpers/dataDaVenda";
import RegistrarComissaoDaVendaService from "./RegistrarComissaoDaVendaService";
import { TipoDoValor } from "../../helpers/tipoDoValor";
import { ehVendaRepetida } from "../../helpers/vendaRepetida";

interface Request {
  ticketId: number | string;
  companyId: number;
  value: number | string;
  /**
   * Quem lançou o valor. Vai como autor da troca de coluna, e é o que faz a
   * venda ter um VENDEDOR.
   *
   * Este caminho era o único do Kanban que não passava o autor, e o preço
   * ficou invisível por meses: lançar o valor move o card para a coluna de
   * fechamento, e o evento `column_changed` nascia sem ninguém. Como o
   * relatório de vendedores credita a venda a quem fechou, ela ia para a linha
   * "sem vendedor" — medido em 2026-09-25 na Empresa 1: 9 das 13 vendas
   * fechadas assim, todas sem autor.
   *
   * Nulo é caso legítimo: a API externa lança valor com o token da conexão,
   * sem pessoa por trás.
   */
  actionUserId?: number | null;
  /**
   * Se o lançamento do valor leva o card para a coluna de fechamento.
   *
   * Muitas lojas anotam o valor ORÇADO no card antes de a venda fechar; mover
   * sozinho contava como venda (relatório, metas, comissão, Purchase na Meta)
   * um negócio que ainda não aconteceu. Desde 2026-09-29 quem lança escolhe.
   *
   * `false` explícito não move. Ausente mantém o comportamento antigo (move),
   * para a aba com bundle antigo não mudar de comportamento no meio do dia.
   */
  moverParaFechamento?: boolean;
  /** Data da venda ("AAAA-MM-DD"). Vazia = agora. */
  valueDate?: string | null;
  /**
   * Tipo do valor: mensalidade ou pagamento único (2026-10-26). `undefined`
   * não mexe no gravado — a aba com bundle antigo manda o valor sem o tipo, e
   * isso não pode apagar o que já estava no card. `null` limpa.
   */
  valueKind?: TipoDoValor | null;
  /**
   * "Nova venda" (2026-11-03): `value` é o valor DESTA venda, somado ao total
   * do card, e não o novo total. O cliente que volta cai no mesmo card (o
   * atendimento só reabre), e lançar a segunda venda pelo campo de valor
   * apagava a primeira. Num card sem valor é o primeiro lançamento comum.
   */
  novaVenda?: boolean;
  /**
   * A O.S. concluída que lançou este valor (2026-11-03). Vai na linha do
   * histórico, cujo índice único impede a mesma O.S. de virar duas vendas.
   */
  serviceOrderId?: number | null;
  /**
   * Leva o card para a coluna de fechamento mesmo quando ele já tinha valor.
   * Corrigir um valor nunca move o card; a O.S. concluída é a exceção: o valor
   * que estava fora da coluna de fechamento era orçamento, e a O.S. concluída
   * é a venda.
   */
  forcarFechamento?: boolean;
}

interface Response {
  ticket: Ticket;
  /** coluna para onde o card foi movido, ou null se não houve movimento */
  movedToColumn: { id: number; name: string } | null;
}

/**
 * Grava o valor do negócio no card e, quando esse valor é lançado pela
 * primeira vez, move o card para a coluna de fechamento configurada pela
 * empresa (Settings > `kanbanClosedTagId`).
 *
 * O gatilho é a TRANSIÇÃO de "sem valor" para "com valor" — corrigir um valor
 * já existente não mexe na coluna. Sem isso, um card que a equipe moveu para
 * outra coluna depois do fechamento (pós-venda, garantia) voltaria para
 * "Fechado" a cada ajuste de digitação.
 *
 * O fechamento é best-effort: falha ao mover não desfaz a gravação do valor.
 */
const SetKanbanValueServiceInterno = async ({
  ticketId,
  companyId,
  value,
  actionUserId = null,
  moverParaFechamento = true,
  valueDate = null,
  valueKind,
  novaVenda = false,
  serviceOrderId = null,
  forcarFechamento = false
}: Request): Promise<Response> => {
  const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
  if (!ticket) {
    throw new AppError("ERR_NO_TICKET_FOUND", 404);
  }

  const anterior = Number(ticket.value) || 0;
  const parsed = Number(value);
  const digitado = isNaN(parsed) ? 0 : parsed;

  // Venda nova só existe sobre uma venda anterior; num card sem valor ela é
  // o primeiro lançamento, pelo caminho de sempre (inclusive mover o card).
  const somando = novaVenda && anterior > 0;
  if (somando && digitado <= 0) {
    throw new AppError("Informe o valor da nova venda.", 400);
  }
  // Mesmo valor do último lançamento, segundos depois: é o clique repetido da
  // tela, não o cliente voltando (ver helpers/vendaRepetida). A O.S. tem a
  // própria trava (índice único por O.S.).
  if (somando && !serviceOrderId) {
    const ultimo = await TicketValueHistory.findOne({
      where: { ticketId: ticket.id, companyId },
      order: [["id", "DESC"]],
      raw: true
    });
    if (ehVendaRepetida(ultimo as any, digitado)) {
      throw new AppError(
        "Esta venda acabou de ser lançada neste card. Se o cliente comprou de novo, lance daqui a 2 minutos.",
        409
      );
    }
  }
  const novo = somando ? Math.round((anterior + digitado) * 100) / 100 : digitado;

  const quando = dataDaVenda(valueDate);
  const campos = {
    value: novo,
    // A data do card é a da PRIMEIRA venda; cada venda nova tem a sua no
    // histórico, que é de onde os relatórios a contam.
    valueAt: novo > 0 ? (somando ? ticket.valueAt || quando : quando) : null,
    ...(valueKind !== undefined ? { valueKind } : {})
  };

  const linha = {
    ticketId: ticket.id,
    companyId,
    userId: actionUserId,
    value: novo,
    previousValue: anterior,
    valueDate: quando,
    // O tipo que VALE depois deste lançamento — o enviado, ou o que o card
    // já tinha quando a tela não mandou nenhum.
    valueKind: valueKind !== undefined ? valueKind : ticket.valueKind ?? null,
    isAdditionalSale: somando,
    serviceOrderId
  };

  // Histórico: uma linha por lançamento, best-effort — não desfaz o valor.
  // Duas exceções gravam total e linha juntos, numa transação: a venda nova
  // (sem a linha ela não existe em relatório nenhum) e o valor da O.S. (a
  // linha é a trava que impede a mesma O.S. de virar duas vendas).
  if (somando || serviceOrderId) {
    await sequelize.transaction(async transaction => {
      await ticket.update(campos, { transaction });
      await TicketValueHistory.create(linha, { transaction });
    });
  } else {
    await ticket.update(campos);
    if (novo !== anterior || valueDate) {
      try {
        await TicketValueHistory.create(linha);
      } catch (err) {
        logger.error(`[kanban] falha ao gravar histórico de valor do card ${ticket.id}: ${err}`);
      }
    }
  }

  // Valor corrigido num card que já é venda refaz a comissão (o % fica, o
  // valor acompanha); valor zerado a desfaz. Se o card ainda vai ser movido
  // para a coluna de fechamento logo abaixo, a troca de coluna chama de novo —
  // e a segunda chamada não faz nada de diferente.
  await RegistrarComissaoDaVendaService({ ticketId: ticket.id, companyId, actionUserId });

  if (novo <= 0 || (anterior > 0 && !forcarFechamento) || moverParaFechamento === false) {
    return { ticket, movedToColumn: null };
  }

  try {
    const closedTagId = await getClosedTagId(companyId, ticket);
    if (!closedTagId) {
      return { ticket, movedToColumn: null };
    }

    // Já está numa coluna de fechamento — outra que não a marcada, como
    // "Serviço finalizado" com papel 'closed'? Já é venda: mover para a
    // marcada só tiraria o card da etapa em que a equipe o pôs.
    const jaNaPrincipal =
      (await TicketTag.count({ where: { ticketId: ticket.id, tagId: closedTagId } })) > 0;
    if (!jaNaPrincipal && (await cardNaColunaDeFechamento(ticket.id, companyId))) {
      return { ticket, movedToColumn: null };
    }

    // A coluna pode ter sido apagada depois de configurada: nesse caso o valor
    // é gravado do mesmo jeito e o card fica onde está.
    const tag = await Tag.findOne({
      where: { id: closedTagId, companyId, kanban: 1 }
    });
    if (!tag) {
      logger.warn(
        `[kanban] coluna de fechamento ${closedTagId} não existe mais (empresa ${companyId})`
      );
      return { ticket, movedToColumn: null };
    }

    const { moved } = await SetTicketKanbanColumnService({
      ticketId: ticket.id,
      tagId: tag.id,
      companyId,
      // Quem lançou o valor é quem está fechando a venda: sem isto o evento
      // nasce sem autor e a venda não tem vendedor.
      actionUserId
    });

    // Automações "ao entrar" só quando o card realmente mudou de coluna —
    // senão um card já em "Fechado" mandaria a mensagem de novo a cada ajuste.
    if (moved) {
      RunEnterAutomationsService({
        ticketId: ticket.id,
        tagId: tag.id,
        companyId,
        event: "on_enter"
      });
    }

    return { ticket, movedToColumn: { id: tag.id, name: tag.name } };
  } catch (err) {
    logger.error(
      `[kanban] falha ao mover o card ${ticket.id} para a coluna de fechamento: ${err}`
    );
    return { ticket, movedToColumn: null };
  }
};

/**
 * Lança o valor e leva a venda ao Caixa (2026-11-03): uma receita por venda,
 * paga com o card na coluna de fechamento e pendente fora dela. A troca de
 * coluna lá dentro já sincroniza; esta chamada cobre o valor lançado sem
 * mover o card. Idempotente e nunca lança.
 */
const SetKanbanValueService = async (req: Request): Promise<Response> => {
  const resultado = await SetKanbanValueServiceInterno(req);
  await SincronizarCaixaDoCardService({
    ticketId: resultado.ticket.id,
    companyId: req.companyId
  });
  return resultado;
};

export default SetKanbanValueService;
