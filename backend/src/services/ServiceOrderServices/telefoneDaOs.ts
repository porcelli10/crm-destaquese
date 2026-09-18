import { comDdiDoBrasil } from "../../helpers/numeroBrasileiro";

export type MotivoDoTelefone = "sem_telefone" | "telefone_incompleto";

/**
 * O telefone digitado no balcão, normalizado.
 *
 * `comDdiDoBrasil` carimba o 55 em 10 ou 11 dígitos; o que sobra abaixo de 12 é
 * **DDD faltando**, e não há como inferi-lo. Parar aqui é o que impede o
 * contato-fantasma — o mesmo defeito que o disparo de template custou em
 * 2026-08-31, quando 124 contatos duplicaram gente real porque o número curto
 * foi aceito cru. Adivinhar o DDD da loja seria pior: acerta na maioria e manda
 * a O.S. de um cliente para um estranho no dia em que erra.
 *
 * Ela **não lança**, ao contrário do `numeroDeDestinoDoTemplate`: aqui quem
 * chama precisa distinguir "não tem telefone" de "tem, e está pela metade" para
 * escrever a frase certa na tela. Um número da base está gravado como
 * `8399857-3477`, com hífen e sem o 55 — é por isso que a normalização vem
 * antes de qualquer consulta.
 *
 * Morava em `ResolverDestinoDaOsService` e saiu em 2026-09-18, quando a
 * CRIAÇÃO da O.S. passou a precisar dela: aquele arquivo importa o
 * `FindOrCreateTicketService`, que arrasta meio sistema — e quem só precisa da
 * régua não deve carregar o resto. O resolvedor a reexporta.
 */
export const telefoneDaOs = (
  valor: unknown
): { numero?: string; motivo?: MotivoDoTelefone } => {
  const cru = String(valor ?? "").trim();

  if (!cru) return { motivo: "sem_telefone" };

  const numero = comDdiDoBrasil(cru);

  if (numero.length < 12) return { motivo: "telefone_incompleto" };

  return { numero };
};
