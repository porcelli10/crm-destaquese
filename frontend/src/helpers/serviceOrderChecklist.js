// Espelha backend/src/services/ServiceOrderServices/serviceOrderChecklist.ts.
export const CHECKLIST_ITENS = [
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
