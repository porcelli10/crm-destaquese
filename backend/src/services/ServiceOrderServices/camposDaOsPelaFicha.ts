import { chaveDeCampo } from "../ContactAgentFieldServices/fichaDoAgente";

/*
 * O que a O.S. automática consegue preencher a partir do que a conversa já
 * disse — e de onde.
 *
 * Duas fontes, nesta ordem: a **ficha do cliente** (`ContactAgentFields`, a
 * memória que o agente e a equipe dividem, por CONTATO) e os **campos do
 * card** (`TicketCustomFields`, por ATENDIMENTO — é onde o agente grava o
 * "Resumo da conversa" e a "Data de agendamento"). A ficha vence porque é o
 * dado confirmado; o card é o que o agente anotou de passagem.
 *
 * Medido em 2026-09-18, antes de escrever: a ficha tem "Aparelho/modelo" (28)
 * e "Interesse" (37); o card tem "Serviço" (75). **Não existe "Marca", "Tipo
 * de equipamento" nem "Problema relatado" em lugar nenhum da base** — para a
 * O.S. nascer com esses campos, a empresa precisa acrescentá-los à ficha
 * (Configurações › Ficha do cliente) e o agente passa a preenchê-los. Por
 * isso os quatro entraram nos `CAMPOS_SUGERIDOS`.
 *
 * Cada campo aceita VÁRIOS nomes, na ordem de preferência. É o mesmo desenho
 * dos aliases de coluna do `produtoExterno`: cada nome é uma grafia que
 * alguém já usou ou vai usar, e o custo de um alias a mais é zero.
 */

export interface CampoNomeado {
  name: string;
  value: string;
}

/** Nome preferido → aliases aceitos, do mais específico ao mais vago. */
export const NOMES_POR_CAMPO = {
  equipmentType: ["Tipo de equipamento", "Tipo de aparelho", "Equipamento", "Tipo"],
  brand: ["Marca"],
  model: ["Modelo", "Aparelho/modelo", "Aparelho", "Produto"],
  reportedIssue: ["Problema relatado", "Problema", "Defeito", "Interesse", "Serviço"],
  address: ["Endereço"]
} as const;

export type CampoDaOs = keyof typeof NOMES_POR_CAMPO;

const primeiroValor = (
  fontes: CampoNomeado[][],
  nomes: readonly string[]
): string | undefined => {
  for (const nome of nomes) {
    const chave = chaveDeCampo(nome);
    for (const fonte of fontes) {
      const campo = fonte.find(f => chaveDeCampo(f.name) === chave);
      const valor = campo?.value?.trim();
      if (valor) return valor;
    }
  }
  return undefined;
};

/**
 * Os campos da O.S. que dá para preencher, ou nada — nunca uma string vazia,
 * que apareceria no PDF como um campo em branco com rótulo.
 *
 * A ordem de busca é: para cada NOME (do preferido ao vago), primeiro a
 * ficha, depois o card. Assim "Modelo" na ficha vence "Aparelho/modelo" no
 * card, e "Aparelho/modelo" na ficha vence "Produto" em qualquer lugar.
 */
export const camposDaOsPelaFicha = (
  ficha: CampoNomeado[],
  card: CampoNomeado[] = []
): Partial<Record<CampoDaOs, string>> => {
  const fontes = [ficha, card];
  const resultado: Partial<Record<CampoDaOs, string>> = {};

  (Object.keys(NOMES_POR_CAMPO) as CampoDaOs[]).forEach(campo => {
    const valor = primeiroValor(fontes, NOMES_POR_CAMPO[campo]);
    if (valor) resultado[campo] = valor;
  });

  return resultado;
};
