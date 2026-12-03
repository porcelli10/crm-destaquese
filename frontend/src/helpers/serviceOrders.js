import api from "../services/api";

// Espelha backend/src/services/ServiceOrderServices/serviceOrderStatus.ts.
export const SERVICE_ORDER_STATUSES = [
  "aberto",
  "avaliacao",
  "orcamento",
  "aprovado",
  "reprovado",
  "sem_reparo",
  "concluido",
  "garantia",
];

const STATUS_LABELS = {
  aberto: "Aberto",
  avaliacao: "Em avaliação",
  orcamento: "Orçamento enviado",
  aprovado: "Aprovado",
  reprovado: "Reprovado",
  sem_reparo: "Sem reparo",
  concluido: "Concluído",
  garantia: "Em garantia",
  entregue: "Entregue ao cliente",
};

const STATUS_COLORS = {
  aberto: "#6B7280",
  avaliacao: "#F59E0B",
  orcamento: "#3B82F6",
  aprovado: "#10B981",
  reprovado: "#EF4444",
  sem_reparo: "#F97316",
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

/*
 * Situações criadas pela empresa (2026-12-03). Cada uma equivale a uma etapa
 * fixa (`baseStatus`); a O.S. guarda o `status` (a etapa) e o `situationId`.
 * Quem mostra o nome usa `rotuloDaOs`/`corDaOs`, que preferem a situação.
 */
export const fetchSituacoes = async () => {
  const { data } = await api.get("/service-order-situations");
  return Array.isArray(data) ? data : [];
};

/** Nome que a O.S. mostra: a situação (`situation` ou `situacao` do resumo) ou a etapa fixa. */
export const rotuloDaOs = (os) =>
  (os && os.situation && os.situation.name) ||
  (os && os.situacao && os.situacao.nome) ||
  statusLabel(os && os.status);

export const corDaOs = (os) =>
  (os && os.situation && os.situation.color) ||
  (os && os.situacao && os.situacao.cor) ||
  statusColor(os && os.status);

/**
 * Opções do seletor de situação: cada etapa fixa seguida das situações que
 * equivalem a ela. `value` é a etapa ("aprovado") ou "s:<id>".
 */
export const opcoesDeSituacao = (situacoes = []) => {
  const lista = [];
  SERVICE_ORDER_STATUSES.forEach((status) => {
    lista.push({ value: status, label: statusLabel(status), status, situacao: false });
    situacoes
      .filter((s) => s.baseStatus === status)
      .forEach((s) =>
        lista.push({ value: `s:${s.id}`, label: s.name, status, situacao: true, cor: s.color })
      );
  });
  return lista;
};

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

/**
 * Quanto falta da garantia (2026-11-03). Ela conta da CONCLUSÃO da O.S.
 * (`closedAt`): é quando o aparelho fica pronto para retirar, e o CRM não
 * registra a data de entrega. Por dia civil do Brasil.
 *
 * Devolve `null` sem garantia; `{ pendente: true }` com garantia mas ainda não
 * concluída; senão `{ dias, ate }` — `dias` negativo = vencida há tantos dias.
 */
export const garantiaRestante = (closedAt, warrantyDays, agora = Date.now()) => {
  const prazo = parseInt(warrantyDays, 10) || 0;
  if (prazo <= 0) return null;
  if (!closedAt) return { pendente: true, prazo };
  const dia = (ms) => Math.floor((ms - 3 * 3600 * 1000) / 86400000);
  const inicio = dia(new Date(closedAt).getTime());
  const fim = inicio + prazo;
  const ate = new Date(fim * 86400000 + 12 * 3600 * 1000);
  return { dias: fim - dia(agora), ate, prazo };
};

/** O texto curto da garantia, para a lista e o formulário. */
export const textoDaGarantia = (g) => {
  if (!g) return "";
  if (g.pendente) return `Garantia de ${g.prazo} dias: começa a contar na conclusão`;
  const ate = g.ate.toLocaleDateString("pt-BR", { timeZone: "UTC" });
  if (g.dias > 1) return `Garantia: faltam ${g.dias} dias (até ${ate})`;
  if (g.dias === 1) return `Garantia: falta 1 dia (até ${ate})`;
  if (g.dias === 0) return `Garantia: vence hoje (${ate})`;
  return `Garantia vencida há ${-g.dias} ${-g.dias === 1 ? "dia" : "dias"} (${ate})`;
};

/**
 * Quem abriu a O.S. O usuário que criou (`user`, vem nas listagens) e, sem
 * ele, o nome do primeiro registro do histórico — é onde ficam as O.S. abertas
 * pela automação ("Automação «Agendamento»") e as importadas do InforOS.
 * Uma régua só para a lista, o quadro e o modal.
 */
export const quemAbriuAOs = (order) => {
  if (order?.user?.name) return order.user.name;
  try {
    const historico =
      typeof order?.statusHistory === "string"
        ? JSON.parse(order.statusHistory)
        : order?.statusHistory;
    const nome = Array.isArray(historico) ? historico[0]?.userName : null;
    return nome ? String(nome) : null;
  } catch (err) {
    return null;
  }
};
