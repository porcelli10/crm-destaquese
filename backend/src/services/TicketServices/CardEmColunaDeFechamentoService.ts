import { QueryTypes } from "sequelize";
import sequelize from "../../database";
import { EH_COLUNA_DE_FECHAMENTO } from "../ReportService/fechamentoPorOrigem";

export interface CardFechado {
  /** Nome da coluna de fechamento em que o card está. */
  coluna: string;
  /** Quando o card ENTROU nela (o vínculo é recriado a cada movida). */
  entrada: Date;
}

/**
 * Quais destes atendimentos estão com o card numa coluna de FECHAMENTO
 * ("Fechado", "Serviço finalizado", papel 'closed' ou o `closedTagId` do funil),
 * com o nome da coluna e a hora em que o card entrou nela.
 *
 * ## Por que existe (2026-11-23)
 *
 * Card em "Fechado" quer dizer que o caso já foi resolvido — pelo atendente ou
 * na loja, pessoalmente (Fábio). O job de despausa não olhava a coluna e
 * devolvia esses atendimentos para a fila por inatividade: o agente voltava,
 * respondia uma pergunta velha e religava o follow-up ("Conseguiu se organizar
 * para trazer o iPad?" para quem já estava com o iPad na loja — Motocell,
 * Murilo). Medido em 7 dias: 212 devoluções de card já fechado, 15 empresas.
 *
 * A régua de "é coluna de fechamento" é a MESMA do relatório
 * (`EH_COLUNA_DE_FECHAMENTO`): papel 'lost' nunca conta, e nome que nega
 * ("Não fechado") fica de fora.
 *
 * Em LOTE, como `ticketsComAgenteTravado`: o job avalia até 200 candidatos por
 * rodada, de dez em dez minutos.
 */
export const ticketsComCardFechado = async (
  companyId: number,
  ticketIds: number[]
): Promise<Map<number, CardFechado>> => {
  const mapa = new Map<number, CardFechado>();
  if (!ticketIds.length) return mapa;

  const linhas: { ticketId: number; coluna: string; entrada: Date }[] =
    await sequelize.query(
      `SELECT tt."ticketId", tg."name" AS coluna, MAX(tt."createdAt") AS entrada
         FROM "TicketTags" tt
         JOIN "Tags" tg ON tg."id" = tt."tagId"
         LEFT JOIN "Pipelines" p ON p."id" = tg."pipelineId"
        WHERE tt."ticketId" IN (:ticketIds)
          AND tg."companyId" = :companyId
          AND tg."kanban" = 1
          AND COALESCE(${EH_COLUNA_DE_FECHAMENTO("tg", "p")}, false)
        GROUP BY tt."ticketId", tg."name"`,
      {
        replacements: { ticketIds, companyId },
        type: QueryTypes.SELECT
      }
    );

  for (const linha of linhas) {
    const id = Number(linha.ticketId);
    const entrada = new Date(linha.entrada);
    const atual = mapa.get(id);
    if (!atual || entrada > atual.entrada) {
      mapa.set(id, { coluna: String(linha.coluna), entrada });
    }
  }
  return mapa;
};

export interface CasoFechado {
  coluna: string;
  /** O cliente escreveu DEPOIS de o card entrar na coluna de fechamento. */
  clienteVoltou: boolean;
}

/**
 * O card deste atendimento está numa coluna de fechamento? Com o nome dela e se
 * o cliente escreveu depois de o card entrar lá. `null` = não está.
 *
 * Usada no evento que solta o agente (`ticket.returned`, `ticket.closed`,
 * `ticket.reopened`): com o caso fechado, o agente volta mas não fala sozinho
 * (nem pergunta antiga, nem follow-up) e trata a próxima mensagem do cliente
 * como assunto novo — o caso pode ter sido resolvido na bancada, sem nada no
 * WhatsApp (Fábio, 2026-11-23).
 */
export const casoFechadoDoTicket = async (
  companyId: number,
  ticketId: number
): Promise<CasoFechado | null> => {
  const card = (await ticketsComCardFechado(companyId, [ticketId])).get(ticketId);
  if (!card) return null;

  const [linha]: { ultima: Date | null }[] = await sequelize.query(
    `SELECT MAX("createdAt") AS ultima
       FROM "Messages"
      WHERE "companyId" = :companyId
        AND "ticketId" = :ticketId
        AND "fromMe" = false
        AND "importedHistory" = false`,
    { replacements: { companyId, ticketId }, type: QueryTypes.SELECT }
  );
  const ultima = linha?.ultima ? new Date(linha.ultima) : null;
  return { coluna: card.coluna, clienteVoltou: !!ultima && ultima > card.entrada };
};

export default ticketsComCardFechado;
