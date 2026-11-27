/*
 * Legenda de cada anexo num envio com VÁRIAS mídias pela API externa
 * (`POST /api/messages/send` com `medias[]` + `body`).
 *
 * O `body` é UMA legenda para o envio inteiro, não uma por arquivo. Antes ela ia
 * em todos os anexos: produto com 2 fotos chegava ao cliente com a descrição
 * inteira (nome, preço, configuração) embaixo de cada foto — i9 Informática
 * 16/11, Notebook ASUS Vivobook com a arte e a foto real. Mesma regra que o
 * agente de IA já usava nos caminhos que não passam pelo CRM: legenda só na 1ª.
 */
export const legendaDoAnexo = (indice: number, body?: string): string =>
  indice === 0 ? body || "" : "";
