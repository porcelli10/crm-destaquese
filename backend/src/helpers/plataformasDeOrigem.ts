/**
 * De onde um lead pode ter vindo.
 *
 * Lista fechada, validada na gravação da regra — a mesma régua dos status de
 * O.S. (`serviceOrderStatus.ts`). Sem ela, cada pessoa escreveria a plataforma
 * do seu jeito ("Google", "google ads", "GOOGLE") e o relatório mostraria a
 * mesma origem em três linhas.
 *
 * "outro" existe para o caso que não cabe em nenhuma: é melhor uma origem
 * genérica confirmada por alguém do que a pessoa escolher a plataforma errada
 * por não achar a certa. Foi o que a base mostrou — a empresa 6 tem uma frase
 * de **vaga de emprego** chegando pelo mesmo caminho ("Olá! Tenho interesse na
 * vaga de vendedor(a)"), que não é lead de venda e ainda assim é uma origem
 * que alguém quer ver separada.
 *
 * O rótulo em português mora no frontend (`helpers/origemDoLead.js`), como já
 * acontece com o tipo do anúncio da Meta. Aqui ficam só os valores.
 */
export const PLATAFORMAS_DE_ORIGEM = [
  "google",
  "meta",
  "instagram",
  "site",
  "tiktok",
  "outro"
] as const;

export type PlataformaDeOrigem = typeof PLATAFORMAS_DE_ORIGEM[number];

export const ehPlataformaValida = (valor?: string | null): boolean =>
  PLATAFORMAS_DE_ORIGEM.includes(String(valor) as PlataformaDeOrigem);

/** As duas decisões possíveis sobre uma frase sugerida. */
export const STATUS_DA_REGRA = ["confirmada", "ignorada"] as const;

export type StatusDaRegra = typeof STATUS_DA_REGRA[number];

export const ehStatusValido = (valor?: string | null): boolean =>
  STATUS_DA_REGRA.includes(String(valor) as StatusDaRegra);
