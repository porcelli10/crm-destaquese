import { semAcento } from "./buscaSemAcento";

/** Quantos digitos o termo precisa ter para valer como busca de TELEFONE. */
const DIGITOS_MINIMOS_DO_TELEFONE = 3;

/**
 * A empresa casa com o que foi digitado?
 *
 * Regra unica, exportada, porque ela e o proprio recurso — a lista, a contagem
 * e o estado vazio precisam concordar sobre o que "achou" quer dizer.
 *
 * ## O ID casa por IGUALDADE, nao por pedaco
 *
 * Esta operacao se refere as empresas por numero o tempo todo ("empresa 9",
 * "empresa 21"): e assim que os relatorios, os scripts e a documentacao as
 * nomeiam, entao e assim que alguem vai procurar. Por pedaco, "1" traria 1,
 * 10, 11, 15, 18, 21 e 31 — e a que se procurava ficaria no meio.
 *
 * ## O TELEFONE so entra com 3+ digitos, e isso foi medido
 *
 * Das 38 empresas, **12 tem telefone** (medido em 2026-09-03). Um termo de um
 * digito casaria com quase todos eles e enterraria justamente o id exato que a
 * pessoa digitou. Com 3 digitos o telefone volta a ser uma busca de telefone.
 */
export const casaComBusca = (empresa, termo) => {
  const alvo = semAcento(termo).trim();

  if (!alvo) return true;

  if (semAcento(empresa.name).includes(alvo)) return true;
  if (semAcento(empresa.email).includes(alvo)) return true;

  const digitados = alvo.replace(/[^0-9]/g, "");

  if (!digitados) return false;

  // O id so e comparado quando o termo e SO digito: "cell 21" nao e uma busca
  // por id, e casar ali devolveria a empresa 21 no meio de uma busca por nome.
  if (digitados === alvo && String(empresa.id) === digitados) return true;

  if (digitados.length >= DIGITOS_MINIMOS_DO_TELEFONE) {
    const telefone = String(empresa.phone || "").replace(/[^0-9]/g, "");
    if (telefone && telefone.includes(digitados)) return true;
  }

  return false;
};
