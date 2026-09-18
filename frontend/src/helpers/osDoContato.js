import api from "../services/api";

/**
 * A O.S. em andamento de um contato, a mais recente, com quantas ele tem.
 *
 * Quem decide o que é "em andamento" é o SERVIDOR (`emAndamento=true` em
 * `/service-orders`, sobre `STATUS_QUE_ENCERRAM`). A lista de status não é
 * reescrita aqui: o chip do card, o filtro "Com O.S." e o painel ao lado da
 * conversa precisam concordar, e a régua do servidor é a única que a
 * automação do Kanban também lê.
 *
 * A listagem vem ordenada por número decrescente, então o primeiro item é a
 * O.S. mais nova. `emAndamento` é o `count` — o painel escreve "+N em
 * andamento" quando há mais de uma, e o card mostra só a mais nova.
 *
 * Devolve `null` quando não há nenhuma. É o formato que `ListTicketsService`
 * pendura em `ticket.serviceOrder`, mais o registro inteiro (itens, problema
 * relatado) que o painel usa e o card ignora.
 */
export const buscarOsEmAndamento = async (contactId) => {
  if (!contactId) return null;
  const { data } = await api.get("/service-orders", {
    params: { contactId, emAndamento: true, pageNumber: 1 },
  });
  const [maisRecente] = data?.serviceOrders || [];
  if (!maisRecente) return null;
  return { ...maisRecente, emAndamento: data.count || 1 };
};

/** "Tela · Samsung · A11" — o que o card e o painel escrevem do equipamento. */
export const descricaoDoEquipamento = (os) =>
  [os?.equipmentType, os?.brand, os?.model].filter(Boolean).join(" · ");
