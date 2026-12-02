import { semAcento } from "./buscaSemAcento";

/**
 * Busca local de lista curta (templates, respostas rápidas): o item passa se
 * CADA palavra digitada aparece em algum dos textos dele, em qualquer ordem,
 * sem diferenciar maiúscula nem acento.
 *
 * Frase inteira não serve: quem procura "orcamento reparo" não sabe se o
 * template diz "reparo ... orçamento" ou o contrário — é o mesmo defeito que a
 * busca do estoque teve ("dock carga" não achava "DOCK DE CARGA").
 *
 * Busca vazia deixa tudo passar.
 */
export const casaComBusca = (termo, textos) => {
  const palavras = semAcento(termo).split(/\s+/).filter(Boolean);
  if (!palavras.length) return true;
  const alvo = semAcento((textos || []).filter(Boolean).join(" \n "));
  return palavras.every((p) => alvo.includes(p));
};

export default casaComBusca;
