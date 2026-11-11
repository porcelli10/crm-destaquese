import { Op } from "sequelize";
import TicketCustomField from "../../models/TicketCustomField";

/*
 * Os campos personalizados INTEIROS de vários cards, para a planilha da
 * coluna do Kanban (2026-11-11).
 *
 * O quadro só carrega os dois primeiros campos de cada card, cortados em 120
 * caracteres (é o que o card mostra). Exportar daquilo daria uma planilha
 * incompleta sem avisar ninguém — por isso a planilha pede os campos aqui,
 * numa ida só, pelos ids dos cards da coluna.
 *
 * - O `companyId` entra na BUSCA: id de card de outra empresa simplesmente não
 *   volta, nem se revela que existe.
 * - "_..." são marcadores internos de automação, fora — a mesma régua do card.
 * - Em lotes de 1.000 ids, para não montar um IN gigante numa coluna de
 *   milhares de cards (a raia da IBTECH passou de 5 mil).
 */

export const MAX_CARDS = 10000;
const LOTE = 1000;

export type CamposPorCard = Record<number, { name: string; value: string }[]>;

const CamposDosCardsService = async (
  companyId: number,
  ticketIds: unknown
): Promise<CamposPorCard> => {
  const ids = Array.from(
    new Set(
      (Array.isArray(ticketIds) ? ticketIds : [])
        .map(Number)
        .filter(n => Number.isInteger(n) && n > 0)
    )
  ).slice(0, MAX_CARDS);

  const resultado: CamposPorCard = {};
  for (let i = 0; i < ids.length; i += LOTE) {
    const pedaco = ids.slice(i, i + LOTE);
    const campos = await TicketCustomField.findAll({
      where: {
        companyId,
        ticketId: { [Op.in]: pedaco },
        // DUAS barras: o banco precisa receber `\_%` (sublinhado literal).
        // Com uma só, o JS a descarta, vira `NOT LIKE '_%'` e nenhum campo volta.
        name: { [Op.notLike]: "\\_%" }
      },
      attributes: ["ticketId", "name", "value"],
      order: [["id", "ASC"]]
    });
    for (const c of campos) {
      (resultado[c.ticketId] = resultado[c.ticketId] || []).push({
        name: c.name,
        value: c.value == null ? "" : String(c.value)
      });
    }
  }
  return resultado;
};

export default CamposDosCardsService;
