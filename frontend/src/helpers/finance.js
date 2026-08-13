// Espelha backend/src/services/FinancialServices/FinancialEntryServices.ts.
export const ENTRY_TYPES = [
  { value: "receita", label: "Receita" },
  { value: "despesa", label: "Despesa" },
];

export const SITUATIONS = [
  { value: "", label: "Todas" },
  { value: "aberto", label: "Em aberto" },
  { value: "pago", label: "Pagas" },
  { value: "vencido", label: "Vencidas" },
];

// Categorias de partida, não uma lista fechada: o campo aceita qualquer texto.
export const CATEGORIAS_SUGERIDAS = {
  receita: ["Serviços", "Vendas", "Outros"],
  despesa: ["Peças", "Aluguel", "Energia", "Salários", "Impostos", "Outros"],
};

export const PAYMENT_METHODS = [
  "Dinheiro",
  "PIX",
  "Cartão de débito",
  "Cartão de crédito",
  "Boleto",
  "Transferência",
];

export const formatMoney = (value) => {
  const parsed = parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : 0;
  return number.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
};

export const hojeISO = () => new Date().toISOString().slice(0, 10);

/**
 * Situação do lançamento, para a cor da linha.
 *
 * "vencido" é EM ABERTO com vencimento no passado. O que foi pago com atraso
 * não é vencido — já entrou; marcá-lo em vermelho para sempre faria a tela
 * parecer cheia de problema onde não há.
 */
export const entrySituation = (entry) => {
  if (entry?.paidAt) return "pago";
  if (entry?.dueDate && entry.dueDate < hojeISO()) return "vencido";
  return "aberto";
};

export const formatDate = (iso) => {
  if (!iso) return "—";
  const [ano, mes, dia] = String(iso).slice(0, 10).split("-");
  return `${dia}/${mes}/${ano}`;
};

/** Primeiro e último dia do mês corrente — o padrão da tela. */
export const mesCorrente = () => {
  const agora = new Date();
  const primeiro = new Date(agora.getFullYear(), agora.getMonth(), 1);
  const ultimo = new Date(agora.getFullYear(), agora.getMonth() + 1, 0);
  const iso = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
      d.getDate()
    ).padStart(2, "0")}`;
  return { from: iso(primeiro), to: iso(ultimo) };
};
