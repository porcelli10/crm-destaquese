/*
 * Lê a linha "Interesse do cliente: Alto — motivo" que o resumo por IA escreve
 * (prompt em backend/src/helpers/resumoDaConversa.ts, 2026-12-04). Devolve
 * { nivel: "alto"|"medio"|"baixo", rotulo, motivo } ou null — resumo antigo,
 * editado à mão ou que a IA escreveu fora do formato não ganha selo.
 */
const NIVEIS = { alto: "Alto", medio: "Médio", baixo: "Baixo" };

const semAcento = (s) => s.normalize("NFD").replace(/[̀-ͯ]/g, "");

export const interesseDoResumo = (texto) => {
  if (!texto) return null;
  const linha = String(texto)
    .split(/\r?\n/)
    .find((l) => /^\s*interesse do cliente\s*:/i.test(semAcento(l)));
  if (!linha) return null;
  const resto = linha.slice(linha.indexOf(":") + 1).trim();
  const m = semAcento(resto).match(/^\*{0,2}(alto|medio|baixo)\b/i);
  if (!m) return null;
  const nivel = m[1].toLowerCase();
  const motivo = resto
    .slice(m[0].length)
    .replace(/^[\s*]*[—–\-:,.]\s*/, "")
    .trim();
  return { nivel, rotulo: NIVEIS[nivel], motivo };
};

/** O resumo já tem a análise (é do formato de 2026-12-04 em diante)? */
export const resumoTemAnalise = (texto) => interesseDoResumo(texto) !== null;
