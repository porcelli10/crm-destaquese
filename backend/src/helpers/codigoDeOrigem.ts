/**
 * O código curto que a landing page planta no texto do `wa.me`.
 *
 * ## Por que um código, e não o `gclid` cru
 *
 * O `gclid` do Google tem ~90 caracteres de lixo. Colado no texto que o
 * CLIENTE vai enviar, ele parece spam — e a fragilidade estrutural deste
 * caminho inteiro é que a pessoa pode apagar o texto antes de apertar enviar.
 * Quanto mais feio o texto, mais gente apaga.
 *
 * A landing gera um código de poucos caracteres, manda `{codigo, gclid, utm_*}`
 * para o CRM em segundo plano, e o link fica:
 *
 *     wa.me/5511999999999?text=Olá! Quero um orçamento [g7f3a2b]
 *
 * O texto continua parecendo escrito por uma pessoa, e o `gclid` nunca passa
 * pelo WhatsApp.
 *
 * ## Degrada, não quebra
 *
 * Se o POST da landing falhar, o código chega sem significado: a origem vira
 * "veio de um link marcado, campanha desconhecida" em vez de sumir. E o link
 * do WhatsApp funciona mesmo com o CRM fora do ar — ele é só uma URL.
 *
 * ## O formato NÃO tem dois-pontos, e isso não é estética
 *
 * `[g:7f3a2b]` seria o formato óbvio. Ele casa com o padrão `:nome` que o
 * Sequelize troca por replacement, e derrubaria a consulta que remove o código
 * do corpo — a mesma armadilha que custou o deploy de 2026-08-19, documentada
 * no `CLAUDE.md`. Sem dois-pontos, o problema não pode acontecer.
 */

/**
 * `[g` + 4 a 16 alfanuméricos + `]`.
 *
 * O `g` de "gclid" é fixo e serve de âncora: sem ele, `[abc]` numa mensagem
 * qualquer viraria código. Maiúsculas são aceitas porque o teclado do celular
 * corrige a primeira letra sozinho.
 */
export const PADRAO_DO_CODIGO = /\[[gG]([a-zA-Z0-9]{4,16})\]/;

/** O mesmo padrão em SQL, para remover o código do corpo dentro do banco. */
export const PADRAO_DO_CODIGO_SQL = "\\[[gG][a-zA-Z0-9]{4,16}\\]";

/**
 * O código que veio na mensagem, em minúsculas, ou `null`.
 *
 * Minúsculas porque é assim que ele é gravado no Redis: o corretor do celular
 * transforma `[g7f3a2b]` em `[G7f3a2b]` com frequência suficiente para
 * importar, e um código que não casa por causa disso é uma venda sem origem.
 */
export const extrairCodigo = (corpo?: string | null): string | null => {
  const achado = PADRAO_DO_CODIGO.exec(String(corpo || ""));
  return achado ? achado[1].toLowerCase() : null;
};

/**
 * O corpo sem o código, para a comparação de FRASE continuar funcionando.
 *
 * Sem isto, cada lead teria um texto único: nenhuma regra de frase casaria, e
 * a lista de sugestões viraria um grupo de 1 contato por lead, nunca
 * atingindo o mínimo. A fatia 2 quebraria a fatia 1 em silêncio.
 */
export const removerCodigo = (corpo?: string | null): string =>
  String(corpo || "").replace(new RegExp(PADRAO_DO_CODIGO, "g"), " ");

export default extrairCodigo;
