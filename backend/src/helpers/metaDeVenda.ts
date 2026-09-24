/*
 * Regras puras do painel de metas (2026-09-24).
 *
 * A meta é do MÊS CIVIL DO BRASIL. O container roda em UTC: entre 21h e a
 * meia-noite do último dia o relógio do processo já está no mês seguinte, e
 * uma venda fechada às 22h de 30/09 cairia na meta de outubro. Por isso as
 * pontas levam `-03:00` cravado, como `periodoDoRelatorio` e o `buildWhere`
 * dos Relatórios.
 */

const MES = /^(\d{4})-(0[1-9]|1[0-2])$/;

export const mesValido = (mes: unknown): mes is string =>
  typeof mes === "string" && MES.test(mes);

/** "AAAA-MM" do instante dado, no fuso do Brasil. */
export const mesAtual = (agora: Date = new Date()): string => {
  const brasil = new Date(agora.getTime() - 3 * 60 * 60 * 1000);
  const ano = brasil.getUTCFullYear();
  const mes = String(brasil.getUTCMonth() + 1).padStart(2, "0");
  return `${ano}-${mes}`;
};

/** Início (inclusivo) e fim (exclusivo) do mês, em ISO com o fuso do Brasil. */
export const limitesDoMes = (mes: string): { inicio: string; fim: string } => {
  if (!mesValido(mes)) throw new Error(`mês inválido: ${mes}`);
  const [ano, m] = mes.split("-").map(Number);
  const proxAno = m === 12 ? ano + 1 : ano;
  const proxMes = m === 12 ? 1 : m + 1;
  return {
    inicio: `${mes}-01T00:00:00-03:00`,
    fim: `${proxAno}-${String(proxMes).padStart(2, "0")}-01T00:00:00-03:00`
  };
};

/**
 * Um alvo digitado na tela: número não negativo, ou NULO ("sem meta nesse
 * número"). Vazio vira nulo; lixo é recusado com `undefined` para quem chama
 * dizer o motivo — cair em nulo calado apagaria a meta de alguém.
 */
export const alvo = (
  valor: unknown,
  inteiro: boolean
): number | null | undefined => {
  if (valor === null || valor === undefined || valor === "") return null;
  const n = Number(String(valor).replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return undefined;
  if (inteiro) return Number.isInteger(n) ? n : undefined;
  return Math.round(n * 100) / 100;
};
