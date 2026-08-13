import { Op, WhereOptions } from "sequelize";

export interface FiltroDeOs {
  companyId: number;
  searchParam?: string;
  status?: string;
  contactId?: string | number;
  ticketId?: string | number;
  dateFrom?: string;
  dateTo?: string;
}

/**
 * O filtro das O.S. tem UMA implementacao.
 *
 * A listagem e o quadro (Kanban de status) buscam o mesmo conjunto de ordens,
 * so que agrupado de jeitos diferentes. Duas construcoes do mesmo `where`
 * divergem com o tempo — e a divergencia aparece como "busquei 'iPhone' e a
 * lista achou 8, o quadro achou 6", que e pior do que nao ter busca no quadro.
 *
 * E a mesma regra ja documentada para o `buildWhere` dos Relatorios.
 */
export const buildServiceOrderWhere = ({
  companyId,
  searchParam,
  status,
  contactId,
  ticketId,
  dateFrom,
  dateTo
}: FiltroDeOs): WhereOptions => {
  const where: any = { companyId };

  if (status) {
    // Aceita "aberto,avaliacao" para filtrar por vários de uma vez.
    const statuses = String(status)
      .split(",")
      .map(s => s.trim())
      .filter(Boolean);

    if (statuses.length) {
      where.status = { [Op.in]: statuses };
    }
  }

  if (contactId) {
    where.contactId = contactId;
  }

  if (ticketId) {
    where.ticketId = ticketId;
  }

  if (dateFrom || dateTo) {
    const range: any = {};
    if (dateFrom) range[Op.gte] = new Date(`${dateFrom}T00:00:00`);
    if (dateTo) range[Op.lte] = new Date(`${dateTo}T23:59:59`);
    where.createdAt = range;
  }

  if (searchParam) {
    const term = `%${searchParam.toLowerCase().trim()}%`;
    const numeric = parseInt(searchParam.replace(/\D/g, ""), 10);

    where[Op.or] = [
      { customerName: { [Op.iLike]: term } },
      { customerPhone: { [Op.iLike]: term } },
      { brand: { [Op.iLike]: term } },
      { model: { [Op.iLike]: term } },
      { serialNumber: { [Op.iLike]: term } },
      { equipmentType: { [Op.iLike]: term } },
      ...(Number.isFinite(numeric) ? [{ number: numeric }] : [])
    ];
  }

  return where;
};
