import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import User from "../../models/User";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { getClosedTagId } from "../../helpers/KanbanClosedColumn";
import {
  CHAVE_DO_PERCENTUAL_PADRAO,
  percentualAplicavel,
  valorDaComissao
} from "../../helpers/comissaoDaVenda";
import { logger } from "../../utils/logger";

interface Request {
  ticketId: number | string;
  companyId: number;
  /**
   * Quem acabou de fechar a venda (arrastou o card, ou lançou o valor).
   *
   * É ele que vira o beneficiário congelado, e não o dono do atendimento:
   * `Tickets.userId` só é preenchido por quem ACEITA o atendimento no painel, e
   * quem trabalha pelo Kanban não aceita nada — medido em 2026-09-25, 33 dos 54
   * cards com valor da base estão sem dono. Congelar nulo ali seria congelar
   * "ninguém" justamente nas vendas que uma pessoa fechou.
   *
   * Nulo quando não há pessoa por trás (API externa, automação): aí vale o dono
   * do atendimento, e na falta dele nada é congelado.
   */
  actionUserId?: number | null;
}

export interface ResultadoDaComissao {
  /** o card é uma venda (valor > 0 na coluna de fechamento do funil) */
  venda: boolean;
  commissionRate: number | null;
  commissionAmount: number | null;
  commissionUserId: number | null;
}

/**
 * Grava (ou desfaz) a comissão de um card, a partir do estado ATUAL dele.
 *
 * É chamado dos dois lugares por onde um card vira venda — a troca de coluna
 * (`SetTicketKanbanColumnService`) e o lançamento do valor
 * (`SetKanbanValueService`) — e decide tudo relendo o banco, então chamar
 * duas vezes pelo mesmo movimento é inofensivo. A régua de "é venda" é a
 * mesma do relatório e do Purchase da Meta: valor > 0 E o card na coluna de
 * fechamento do funil dele.
 *
 * ## O que congela, e o que não
 *
 * Na primeira vez em que o card é venda, o % (do atendente, ou o padrão da
 * empresa) e o beneficiário (quem fechou a venda, ou o dono do atendimento) são
 * FOTOGRAFADOS e não mudam mais: reajustar o % de alguém não reescreve o que
 * ele já vendeu. O VALOR da comissão, esse, é refeito a cada chamada a partir
 * do `value` atual — quem digitou 1.000 no lugar de 10.000 e corrigiu tem a
 * comissão corrigida junto. O que congela é o percentual, não o erro.
 *
 * Card que DEIXA de ser venda (saiu da coluna, valor zerado) tem os três
 * campos limpos: a comissão descreve uma venda, e sem venda não descreve
 * nada. Voltando a fechar, congela de novo com o % de então.
 *
 * ## Sem % configurado, nada é gravado — e nada é inventado
 *
 * Empresa sem `salesCommissionRate` e atendente sem % próprio deixam os três
 * campos nulos. O relatório conta esses casos à parte ("N vendas sem %
 * configurado") em vez de somar R$ 0 como se fosse comissão. E como nada
 * congelou, o dia em que o admin configurar o % alcança a venda na próxima
 * chamada — não fica um `0` fotografado bloqueando.
 *
 * NUNCA lança: roda dentro do arrastar do card e do lançamento do valor, e um
 * erro ao anotar a comissão não pode desfazer o que acabou de acontecer.
 */
const RegistrarComissaoDaVendaService = async ({
  ticketId,
  companyId,
  actionUserId = null
}: Request): Promise<ResultadoDaComissao | null> => {
  try {
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: [
        "id",
        "value",
        "pipelineId",
        "userId",
        "commissionRate",
        "commissionAmount",
        "commissionUserId"
      ]
    });
    if (!ticket) return null;

    const valor = Number(ticket.value) || 0;
    const closedTagId = valor > 0 ? await getClosedTagId(companyId, ticket) : null;
    const naColuna = closedTagId
      ? (await TicketTag.count({
          where: { ticketId: ticket.id, tagId: closedTagId }
        })) > 0
      : false;
    const venda = valor > 0 && naColuna;

    const atual = {
      commissionRate:
        ticket.commissionRate === null || ticket.commissionRate === undefined
          ? null
          : Number(ticket.commissionRate),
      commissionAmount:
        ticket.commissionAmount === null || ticket.commissionAmount === undefined
          ? null
          : Number(ticket.commissionAmount),
      commissionUserId: ticket.commissionUserId ?? null
    };

    if (!venda) {
      if (
        atual.commissionRate !== null ||
        atual.commissionAmount !== null ||
        atual.commissionUserId !== null
      ) {
        await ticket.update(
          { commissionRate: null, commissionAmount: null, commissionUserId: null },
          { silent: true }
        );
      }
      return { venda: false, commissionRate: null, commissionAmount: null, commissionUserId: null };
    }

    let rate = atual.commissionRate;
    let beneficiario = atual.commissionUserId;

    if (rate === null) {
      // Primeira vez como venda: fotografa o % e QUEM FECHOU. Sem pessoa por
      // trás (API externa, automação), vale o dono do atendimento.
      beneficiario = actionUserId ?? ticket.userId ?? null;
      const atendente = beneficiario
        ? await User.findOne({
            where: { id: beneficiario, companyId },
            attributes: ["id", "commissionRate"]
          })
        : null;
      const padrao = await ListSettingsServiceOne({
        companyId,
        key: CHAVE_DO_PERCENTUAL_PADRAO
      });
      rate = percentualAplicavel({
        doAtendente: atendente?.commissionRate,
        daEmpresa: padrao?.value
      });
    }

    const amount = valorDaComissao(valor, rate);

    if (
      rate !== atual.commissionRate ||
      amount !== atual.commissionAmount ||
      beneficiario !== atual.commissionUserId
    ) {
      // `silent`: a lista de atendimentos ordena por `updatedAt`, e anotar a
      // comissão não é movimento na conversa.
      await ticket.update(
        {
          commissionRate: rate,
          commissionAmount: amount,
          commissionUserId: beneficiario
        },
        { silent: true }
      );
    }

    return {
      venda: true,
      commissionRate: rate,
      commissionAmount: amount,
      commissionUserId: beneficiario
    };
  } catch (err: any) {
    logger.error(
      `[comissao] falha ao registrar a comissao do card ${ticketId} (empresa ${companyId}): ${err?.message}`
    );
    return null;
  }
};

export default RegistrarComissaoDaVendaService;
