import api from "../services/api";

// Espelha backend/src/services/ServiceOrderServices/serviceOrderStatus.ts.
export const SERVICE_ORDER_STATUSES = [
  "aberto",
  "avaliacao",
  "orcamento",
  "aprovado",
  "reprovado",
  "concluido",
  "garantia",
];

const STATUS_LABELS = {
  aberto: "Aberto",
  avaliacao: "Em avaliação",
  orcamento: "Orçamento enviado",
  aprovado: "Aprovado",
  reprovado: "Reprovado",
  concluido: "Concluído",
  garantia: "Em garantia",
};

const STATUS_COLORS = {
  aberto: "#6B7280",
  avaliacao: "#F59E0B",
  orcamento: "#3B82F6",
  aprovado: "#10B981",
  reprovado: "#EF4444",
  concluido: "#682EE3",
  garantia: "#0EA5E9",
};

export const statusLabel = (status) => STATUS_LABELS[status] || status;

// Quais status avisam o cliente é configurável por empresa (modal "Avisos" na
// página de O.S.), então vem sempre do backend.
export const fetchNotifiedStatuses = async () => {
  const { data } = await api.get("/service-orders/notifications");
  return Object.entries(data.notifications || {})
    .filter(([, entry]) => entry && entry.enabled)
    .map(([status]) => status);
};

export const statusColor = (status) => STATUS_COLORS[status] || "#6B7280";

export const formatMoney = (value) => {
  const parsed = parseFloat(value);
  const number = Number.isFinite(parsed) ? parsed : 0;
  return number.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
};

export const formatOrderNumber = (number) =>
  String(number || 0).padStart(4, "0");

// O PDF vem por uma rota autenticada, então não dá para apontar um <a href>
// direto: baixamos como blob pelo axios (que já injeta o token) e abrimos.
export const openServiceOrderPdf = async (id, number) => {
  const { data } = await api.get(`/service-orders/${id}/pdf`, {
    responseType: "blob",
  });

  const blob = new Blob([data], { type: "application/pdf" });
  const url = window.URL.createObjectURL(blob);
  const win = window.open(url, "_blank");

  // Popup bloqueado: cai para download direto.
  if (!win) {
    const link = document.createElement("a");
    link.href = url;
    link.download = `OS-${formatOrderNumber(number)}.pdf`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  setTimeout(() => window.URL.revokeObjectURL(url), 60000);
};

/**
 * Manda a O.S. ao cliente e devolve o que aconteceu.
 *
 * A rota responde **200 mesmo quando não deu** — janela de 24h fechada,
 * telefone pela metade —, com `{ ok, motivo, mensagem, link }`. Por isso quem
 * chama tem de olhar o `ok`, e não só o `catch`: são os casos que pedem uma AÇÃO
 * de quem clicou, e a ação costuma ser copiar o link público da O.S.
 *
 * Existe uma implementação só porque são dois botões — o do modal e o ícone da
 * lista —, e até 2026-09-10 os dois traduziam o resultado por conta própria: um
 * mostrava `ERR_SERVICE_ORDER_NO_TICKET_TO_SEND` cru e o outro um toast de
 * sucesso que não tinha acontecido.
 */
export const enviarOrdemDeServico = async (id) => {
  const { data } = await api.post(`/service-orders/${id}/send`, {});
  return data || {};
};
