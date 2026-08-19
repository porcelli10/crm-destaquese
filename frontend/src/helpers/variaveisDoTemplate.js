/**
 * As variáveis `{{1}}`, `{{2}}`… de um message template, do lado da tela.
 *
 * Quem monta os parâmetros que vão para a Meta é o BACKEND
 * (`helpers/variaveisDeTemplate.ts`) — aqui só se descobre QUAIS variáveis o
 * modelo tem, para desenhar um campo para cada uma. A tela manda os valores
 * crus (`manualVariables`) e o corpo do modelo (`processedText`); o servidor
 * monta o array de parâmetros e o texto que fica no histórico.
 *
 * É de propósito: a ordem dos parâmetros é casada por POSIÇÃO pela Meta, e uma
 * segunda montagem aqui divergiria justamente nisso — o valor certo chegaria
 * no lugar errado, sem erro nenhum.
 */

const MARCADOR = /\{\{\s*(\d+)\s*\}\}/g;

const componente = (template, tipo) =>
  template?.components?.find((c) => c.type === tipo);

/** O texto do corpo do modelo. É ele que vira o histórico depois de preenchido. */
export const corpoDoTemplate = (template) => componente(template, "BODY")?.text || "";

/**
 * As variáveis do corpo, em ordem e sem repetição.
 *
 * Levantado na produção em 2026-08-19: dos 47 templates aprovados, os
 * componentes existentes são só `BODY` (47) e `BUTTONS` (6) — **nenhum
 * `HEADER`** e nenhum botão com variável. Por isso só o corpo é varrido. Se um
 * dia entrar cabeçalho de mídia ou botão de URL dinâmica, o parâmetro tem
 * outro formato e o lugar de tratar é aqui e no helper do backend.
 *
 * O `exemplo` vem do `example.body_text` que a própria Meta guarda no modelo
 * ("iPhone 13 Pro", "Troca de display") e vira a dica do campo. Sem ele o
 * atendente veria "Variável 2" e teria de deduzir o que ali entra lendo o
 * texto — e é justamente o que ele já está fazendo hoje, errado.
 */
export const variaveisDoTemplate = (template) => {
  const texto = corpoDoTemplate(template);
  if (!texto) return [];

  const exemplos = componente(template, "BODY")?.example?.body_text?.[0] || [];

  const vistas = new Set();
  const lista = [];
  let achado;
  MARCADOR.lastIndex = 0;
  while ((achado = MARCADOR.exec(texto)) !== null) {
    const indice = Number(achado[1]);
    if (vistas.has(indice)) continue;
    vistas.add(indice);
    lista.push({ indice, exemplo: exemplos[indice - 1] || "" });
  }

  return lista.sort((a, b) => a.indice - b.indice);
};

/**
 * O texto com os valores no lugar, só para a pessoa ver antes de enviar. O que
 * fica gravado é o que o backend renderiza — este aqui é a prévia.
 *
 * Variável ainda em branco continua aparecendo como `{{n}}`: apagar o marcador
 * deixaria uma frase que parece pronta e não está.
 */
export const previaComVariaveis = (template, valores = {}) => {
  const texto = corpoDoTemplate(template);
  if (!texto) return "";

  return texto.replace(MARCADOR, (marcador, numero) => {
    const valor = (valores[numero] || "").trim();
    return valor || marcador;
  });
};

/** Quais variáveis ainda estão em branco. Vazio = dá para enviar. */
export const variaveisEmBranco = (template, valores = {}) =>
  variaveisDoTemplate(template).filter(
    (v) => !(valores[String(v.indice)] || "").trim()
  );

/**
 * As variáveis no formato que o backend espera. Chave com as chaves duplas
 * porque é o formato que a API externa já usa há tempos — o helper de lá
 * aceita os dois, e mandar o mesmo dos dois lados evita ter de lembrar qual é
 * qual.
 */
export const variaveisParaEnvio = (template, valores = {}) => {
  const lista = variaveisDoTemplate(template);
  if (!lista.length) return undefined;

  return lista.reduce((acc, v) => {
    acc[`{{${v.indice}}}`] = valores[String(v.indice)] || "";
    return acc;
  }, {});
};
