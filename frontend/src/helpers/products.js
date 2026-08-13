// Espelha backend/src/models/Product.ts e MoveStockService.
export const PRODUCT_TYPES = [
  { value: "peca", label: "Peça" },
  { value: "servico", label: "Serviço" },
];

// Unidades comerciais mais usadas em assistência técnica. O campo é livre —
// a lista é atalho, não trava: a nota fiscal aceita várias outras.
export const PRODUCT_UNITS = ["UN", "PC", "CX", "PAR", "M", "KG", "L"];

export const MOVEMENT_TYPES = [
  { value: "entrada", label: "Entrada" },
  { value: "saida", label: "Saída" },
  { value: "ajuste", label: "Ajuste de contagem" },
];

export const movementLabel = (type) =>
  MOVEMENT_TYPES.find((t) => t.value === type)?.label || type;

export const formatMoney = (value) => {
  const parsed = parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : 0;
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

// O DECIMAL do Postgres volta como string; sem normalizar, "10" > "9" é falso.
export const toNumber = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/**
 * Quantidade sem casas inúteis: 3 e não 3,00; 1,5 continua 1,5.
 *
 * Peça se conta em unidade inteira quase sempre, e "3,00 UN" na tabela é
 * ruído que atrapalha a leitura em lista longa.
 */
export const formatQuantity = (value) => {
  const n = toNumber(value);
  return Number.isInteger(n)
    ? String(n)
    : n.toLocaleString("pt-BR", { minimumFractionDigits: 1, maximumFractionDigits: 2 });
};

/** Sem saldo, no mínimo, ou abaixo dele. Decide a cor da linha na tabela. */
export const stockLevel = (product) => {
  if (product?.type === "servico") return "servico";

  const stock = toNumber(product?.stock);
  const min = toNumber(product?.minStock);

  if (stock < 0) return "negativo";
  if (stock === 0) return "zerado";
  if (min > 0 && stock <= min) return "baixo";
  return "ok";
};
