/**
 * Estados da sincronização de histórico da Coexistência
 * (`Whatsapps.historySyncStatus`).
 *
 * Existem porque "o cliente não tem histórico" tem três causas diferentes, e
 * quem for investigar precisa distinguir: não pedimos, ele recusou na tela do
 * Embedded Signup, ou a janela de 24h da Meta fechou antes. A resposta da API
 * não conta nada disso — ela só confirma que o pedido foi aceito.
 */
export const HISTORICO = {
  NAO_PEDIDO: "nao_pedido",
  PEDIDO: "pedido",
  RECEBIDO: "recebido",
  RECUSADO: "recusado_pelo_cliente",
  EXPIRADO: "expirado",
  FALHOU: "falhou"
} as const;

/** A Meta dá 24h após o onboarding para pedir a sincronização. */
export const JANELA_DE_SINCRONIZACAO_HORAS = 24;

/** Código que a Meta devolve quando o cliente recusou compartilhar. */
export const ERRO_HISTORICO_RECUSADO = 2593109;

/**
 * A janela é contada a partir do onboarding. Passou, não há como buscar o
 * histórico sem offboard + refazer o Embedded Signup — e refazer desvincula os
 * dispositivos do cliente e racha as conversas em duas conexões.
 */
export const janelaAberta = (onboardedAt: Date | null | undefined): boolean => {
  if (!onboardedAt) return false;
  const limite =
    new Date(onboardedAt).getTime() +
    JANELA_DE_SINCRONIZACAO_HORAS * 60 * 60 * 1000;
  return Date.now() < limite;
};
