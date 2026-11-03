// Espelha backend/src/services/ServiceOrderServices/serviceOrderChecklist.ts.
export const CHECKLIST_ITENS = [
  // O que o aparelho trouxe junto: só Sim ou Não (sem "Não testado").
  { key: "comChip", label: "Entrou com chip", simNao: true },
  { key: "comCartaoMemoria", label: "Entrou com cartão de memória", simNao: true },
  { key: "liga", label: "Liga" },
  { key: "tela", label: "Tela sem trincos" },
  { key: "touch", label: "Touch funcionando" },
  { key: "carrega", label: "Carrega" },
  { key: "botoes", label: "Botões funcionando" },
  { key: "camera", label: "Câmeras funcionando" },
  { key: "audio", label: "Alto-falante e microfone" },
  { key: "chip", label: "Reconhece chip" },
  { key: "molhado", label: "Sinais de umidade" },
  { key: "reparo", label: "Sinais de reparo anterior" },
];

/**
 * Três estados, e o terceiro importa: "não testado" é diferente de "não
 * funciona". Aparelho que chega sem carga não tem como ter a câmera testada, e
 * registrar isso como defeito criaria a discussão que o checklist evita.
 */
export const ESTADOS = [
  { value: "", label: "—" },
  { value: "ok", label: "Sim" },
  { value: "nao", label: "Não" },
  { value: "na", label: "Não testado" },
];

/** Os estados que valem para um item: "Não testado" não existe nos de Sim/Não. */
export const estadosDoItem = (item) =>
  item.simNao ? ESTADOS.filter((e) => e.value !== "na") : ESTADOS;

export const parseChecklist = (bruto) => {
  if (!bruto) return {};
  try {
    const dados = typeof bruto === "string" ? JSON.parse(bruto) : bruto;
    return dados && typeof dados === "object" ? dados : {};
  } catch {
    return {};
  }
};

// Só grava o que foi preenchido: um objeto com dez chaves vazias ocuparia
// espaço e faria o PDF imprimir uma tabela de "não testado".
export const serializeChecklist = (estado) => {
  const limpo = Object.fromEntries(
    Object.entries(estado || {}).filter(([, v]) => v)
  );
  return Object.keys(limpo).length ? JSON.stringify(limpo) : null;
};
