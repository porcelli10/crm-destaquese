import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import { getIO } from "../../libs/socket";

export interface ServiceOrderItemData {
  id?: number;
  /** Vinculo opcional com o catalogo; sem ele o item e texto livre. */
  productId?: number | null;
  description: string;
  type?: string;
  quantity?: number | string;
  unitPrice?: number | string;
}

// DECIMAL do Postgres volta como string no Sequelize — sempre normalizar antes
// de somar, senão "10" + "5" vira "105".
export const toNumber = (value: any): number => {
  const parsed = parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

// Campos que o cliente pode gravar. Tudo que não estiver aqui (id, number,
// totalValue, statusHistory, createdAt...) é descartado: o payload chega por
// spread de req.body e não pode ditar chave primária nem valores calculados.
export const WRITABLE_FIELDS = [
  "status",
  "customerName",
  "customerPhone",
  "customerDocument",
  "address",
  "customerEmail",
  "customerBirthDate",
  "addressZip",
  "addressStreet",
  "addressNumber",
  "addressComplement",
  "addressDistrict",
  "addressCity",
  "addressState",
  "addressCityCode",
  "equipmentType",
  "brand",
  "model",
  "serialNumber",
  "color",
  "accessories",
  "condition",
  "devicePassword",
  "reportedIssue",
  "diagnosis",
  "solution",
  "internalNotes",
  "discount",
  "paymentMethod",
  "installments",
  "warrantyDays",
  "deliveryForecast",
  "closedAt",
  "checklist",
  "entryNotes",
  "entryPhotos",
  "technicianId",
  "needsPart",
  "partDescription",
  "urgent",
  "kind",
  "filmApplied",
  "filmType",
  "retiradoEm",
  "fotosManutencao"
];

export const pickWritable = (data: any = {}): any => {
  const picked: any = {};
  WRITABLE_FIELDS.forEach(field => {
    if (data[field] !== undefined) picked[field] = data[field];
  });
  return picked;
};

// Campo de data vindo de <input type="date"> chega como "" quando vazio, e o
// Sequelize estoura ao converter "" em DATE.
export const toDateOrNull = (value: any): Date | null => {
  if (value === null || value === undefined || value === "") return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

// Parcelas: inteiro positivo ou null. Diferente de warrantyDays (que vira 0
// quando vazio), aqui o vazio é "não parcelado" — null, não zero.
export const toIntOrNull = (value: any): number | null => {
  if (value === null || value === undefined || value === "") return null;
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
};

export const calculateTotal = (
  items: ServiceOrderItemData[] = [],
  discount: number | string = 0
): number => {
  const subtotal = items.reduce(
    (acc, item) => acc + toNumber(item.quantity) * toNumber(item.unitPrice),
    0
  );
  const total = subtotal - toNumber(discount);
  return Math.round((total < 0 ? 0 : total) * 100) / 100;
};

export const serviceOrderIncludes = [
  {
    model: ServiceOrderItem,
    as: "items"
  },
  {
    model: Contact,
    as: "contact",
    attributes: ["id", "name", "number", "email"]
  },
  {
    model: Ticket,
    as: "ticket",
    attributes: ["id", "uuid", "status"]
  },
  {
    model: User,
    as: "user",
    attributes: ["id", "name"]
  },
  // Quem fez a 2ª conferência na entrega (2026-11-30).
  {
    model: User,
    as: "conferidoPor",
    attributes: ["id", "name"]
  },
  // Situação criada pela empresa (2026-12-03).
  {
    model: ServiceOrderSituation,
    as: "situation",
    attributes: ["id", "name", "color", "baseStatus"]
  }
];

export const reloadServiceOrder = async (
  id: number
): Promise<ServiceOrder> => {
  return ServiceOrder.findByPk(id, {
    include: serviceOrderIncludes,
    order: [[{ model: ServiceOrderItem, as: "items" }, "id", "ASC"]]
  });
};

export const emitServiceOrder = (
  companyId: number,
  action: "create" | "update" | "delete",
  record: ServiceOrder | { id: number }
): void => {
  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(
    `company-${companyId}-serviceOrder`,
    { action, record }
  );
};

export const formatServiceOrderNumber = (number: number | string): string =>
  String(number || 0).padStart(4, "0");

/*
 * `resolveServiceOrderTicketId` morava aqui e SAIU em 2026-09-10.
 *
 * Ele tinha três degraus e desistia quando os três eram nulos — que é o caso de
 * 27 das 30 O.S. da base, porque a O.S. do balcão nasce sem contato e sem
 * ticket. A regra virou `ResolverDestinoDaOsService`, que acrescenta o quarto
 * degrau (o telefone digitado) e sabe criar contato quando é uma pessoa
 * clicando em "Enviar". Deixá-lo aqui daria duas implementações do mesmo
 * degrau, e a divergência apareceria como "o PDF vai e o aviso de status não".
 */

export const appendStatusHistory = (
  current: string | null,
  entry: { status: string; userId?: number; userName?: string; situacao?: string | null }
): string => {
  let history: any[] = [];
  try {
    history = current ? JSON.parse(current) : [];
    if (!Array.isArray(history)) history = [];
  } catch {
    history = [];
  }

  history.push({
    status: entry.status,
    at: new Date().toISOString(),
    userId: entry.userId || null,
    userName: entry.userName || null,
    // Nome da situação da empresa, quando a O.S. foi para uma (2026-12-03).
    ...(entry.situacao ? { situacao: entry.situacao } : {})
  });

  return JSON.stringify(history);
};
