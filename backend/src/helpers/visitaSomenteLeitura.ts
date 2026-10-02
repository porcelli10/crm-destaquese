/**
 * Visita de super-admin a outra empresa: o que ela pode fazer.
 *
 * O super-admin "entra" na empresa de um cliente com um token que carrega o
 * `companyId` DELA e a marca `somenteLeitura`. Dentro da visita só se lê:
 * atender, mover card, configurar ou apagar seria agir num cliente com o
 * `userId` de alguém que não existe lá — o dono gravado em mensagens, aceites e
 * comissões apontaria para outra empresa, e as abas Equipe e os relatórios
 * passariam a contar errado.
 *
 * A régua é por MÉTODO HTTP, e não uma lista de rotas permitidas: rota nova
 * nasce bloqueada para escrita sem ninguém lembrar de fechá-la. O que é lista é
 * a exceção, e ela é curta de propósito.
 *
 * Vale saber: GET que escreve não é barrado por aqui. O conhecido é a abertura
 * da conversa, que marca as mensagens como lidas — o `MessageController.index`
 * trata a visita como "espiar".
 */

const METODOS_DE_LEITURA = ["GET", "HEAD", "OPTIONS"];

export const requisicaoPermitidaNaVisita = (
  metodo: string,
  caminho: string
): boolean => {
  const m = String(metodo || "").toUpperCase();
  if (METODOS_DE_LEITURA.includes(m)) return true;

  const c = String(caminho || "")
    .split("?")[0]
    .replace(/\/+$/, "");

  // Sair da sessão não mexe em dado do cliente.
  if (m === "DELETE" && c === "/auth/logout") return true;

  // Trocar de empresa visitada sem precisar "voltar" antes.
  if (m === "POST" && /^\/companies\/\d+\/visitar$/.test(c)) return true;

  return false;
};
