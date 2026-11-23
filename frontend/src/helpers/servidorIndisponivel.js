/**
 * "O servidor está fora do ar agora" (23/11/2026).
 *
 * Durante um deploy (ou uma queda) o proxy responde 502/503/504 e algumas
 * requisições nem recebem resposta. O axios descreve isso em inglês
 * ("Request failed with status code 502", "Network Error"), e as telas que
 * mostram `err.message` despejavam esse texto e códigos na cara do atendente.
 *
 * Requisição CANCELADA de propósito (troca de tela) não é isso e fica de fora,
 * senão a mensagem apareceria em toda navegação rápida.
 */
export const MENSAGEM_SERVIDOR_INDISPONIVEL =
  "Estamos realizando uma atualização no sistema. Recarregue a página e, se não resolver, entre em contato com o suporte.";

export const MENSAGEM_SEM_INTERNET =
  "Sem conexão com a internet. Confira a sua rede e tente de novo.";

const STATUS_DE_PROXY = [502, 503, 504];

const foiCancelada = err =>
  err?.code === "ERR_CANCELED" || err?.name === "CanceledError" || err?.__CANCEL__ === true;

/** Devolve a mensagem a mostrar, ou null quando o erro é outro. */
export const mensagemDeServidorIndisponivel = (err, online = typeof navigator === "undefined" ? true : navigator.onLine) => {
  if (!err || typeof err !== "object" || foiCancelada(err)) return null;
  // Só erro do axios: ele tem `config`. Um erro de programa qualquer não vira "atualização".
  if (!err.config && !err.isAxiosError) return null;
  const status = err.response?.status;
  if (status && STATUS_DE_PROXY.includes(status)) return MENSAGEM_SERVIDOR_INDISPONIVEL;
  if (!err.response) return online === false ? MENSAGEM_SEM_INTERNET : MENSAGEM_SERVIDOR_INDISPONIVEL;
  return null;
};
