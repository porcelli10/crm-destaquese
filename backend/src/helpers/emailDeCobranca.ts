/**
 * O e-mail da cobrança: assunto, corpo em HTML e o rodapé de descadastro.
 *
 * Helper PURO, sem model e sem banco, pelo mesmo motivo do
 * `mensagemDeCobranca`: quem só precisa montar a mensagem não deve carregar o
 * Sequelize junto, e é o que permite testar as bordas (texto com `<`, valor
 * zero, empresa sem nome) sem subir nada.
 *
 * ## O CORPO é o mesmo dos outros canais, e isso é decisão
 *
 * O texto vem pronto do `renderizarCobranca` — a mesma frase que sai pelo
 * WhatsApp e pelo SMS. Um texto próprio de e-mail seria uma segunda
 * configuração que ninguém mantém em sincronia, e o cliente receberia duas
 * versões da mesma cobrança conforme o canal que o alcançasse primeiro. É o
 * argumento que já está escrito no `mensagemDeCobranca`, agora com três canais
 * em vez de dois.
 *
 * O que o e-mail acrescenta é o que só ele tem: **assunto** e **rodapé de
 * descadastro**.
 */

/**
 * Escapa o que vai para dentro do HTML.
 *
 * O texto da cobrança é escrito pela loja e carrega o nome do cliente, que vem
 * do WhatsApp — ou seja, de fora. Sem escapar, um contato chamado
 * `<script>` viraria script dentro do e-mail de todo mundo daquela loja.
 *
 * É a mesma razão do `htmlParaTexto` na descrição do evento do Google, só que
 * na direção contrária: lá o HTML de terceiro vira texto; aqui o texto vira
 * HTML e precisa ser neutralizado antes.
 */
export const escaparHtml = (texto: unknown): string =>
  String(texto ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

/**
 * O assunto.
 *
 * Ele não repete a frase do corpo: o assunto é lido na lista da caixa de
 * entrada, onde cabem uns 40 caracteres no celular, e é ele que decide se o
 * e-mail é aberto. Por isso leva o que identifica **quem cobra** e **o que é**,
 * e nada mais.
 *
 * Sem "URGENTE", sem "!!!" e sem cifrão no começo: são exatamente os padrões
 * que os filtros de spam pontuam, e o e-mail cairia na pasta errada — o que
 * neste fluxo significa uma cobrança que ninguém vê e uma loja achando que o
 * cliente ignorou.
 */
export const assuntoDaCobranca = ({
  empresaNome,
  descricao,
  atraso
}: {
  empresaNome?: string | null;
  descricao?: string | null;
  atraso?: number;
}): string => {
  const empresa = String(empresaNome || "").trim();
  const oque = String(descricao || "").trim();

  const base = atraso && atraso > 0 ? "Cobranca em aberto" : "Lembrete de pagamento";

  const partes = [base];
  if (oque) partes.push(oque);

  const assunto = partes.join(" - ");

  return empresa ? `${assunto} | ${empresa}` : assunto;
};

export interface CorpoDeEmail {
  assunto: string;
  texto: string;
  html: string;
}

/**
 * Monta o e-mail a partir do texto já renderizado.
 *
 * ## O HTML é deliberadamente pobre
 *
 * Tabela, estilo inline, nenhuma imagem e nenhum arquivo externo. Não é
 * preguiça: cliente de e-mail não é navegador — o Outlook renderiza com o
 * motor do Word, o Gmail apaga a tag `<style>` do `<head>`, e imagem remota
 * chega bloqueada por padrão na maioria deles. Um layout bonito no navegador
 * chega quebrado em metade das caixas, e um e-mail de cobrança quebrado parece
 * golpe.
 *
 * Pelo mesmo motivo o `texto` vai SEMPRE junto: é o que aparece na prévia da
 * caixa de entrada e o que resta quando o cliente bloqueia HTML.
 */
export const montarEmailDeCobranca = ({
  texto,
  empresaNome,
  descricao,
  atraso,
  urlDeDescadastro,
  /**
   * Assunto pronto, quando quem chama não está cobrando.
   *
   * A felicitação de aniversário reusa este montador — o corpo, o rodapé de
   * descadastro e o HTML são idênticos —, e sem esta porta ela sairia com o
   * assunto **"Lembrete de pagamento"** na caixa de entrada do cliente. O
   * assunto é a única parte que não serve aos dois.
   */
  assunto: assuntoPronto
}: {
  texto: string;
  empresaNome?: string | null;
  descricao?: string | null;
  atraso?: number;
  urlDeDescadastro?: string | null;
  assunto?: string | null;
}): CorpoDeEmail => {
  const assunto =
    String(assuntoPronto || "").trim() ||
    assuntoDaCobranca({ empresaNome, descricao, atraso });

  const corpo = String(texto || "").trim();

  /*
   * O rodapé em texto puro repete o link. Um `List-Unsubscribe` só no
   * cabeçalho atende o Gmail e o Outlook, mas não quem lê em texto puro nem
   * quem usa um cliente antigo — e aí a única saída da pessoa volta a ser o
   * botão de spam.
   */
  const rodapeTexto = urlDeDescadastro
    ? `\n\n---\nPara nao receber mais e-mails desta loja, acesse: ${urlDeDescadastro}`
    : "";

  const rodapeHtml = urlDeDescadastro
    ? `<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #E5E2DA;` +
      `font-size:12px;line-height:1.5;color:#8A8A93">` +
      `Nao quer mais receber e-mails desta loja? ` +
      `<a href="${escaparHtml(urlDeDescadastro)}" style="color:#8A8A93">` +
      `Cancelar o recebimento</a>.</p>`
    : "";

  /*
   * `white-space: pre-line` preserva a quebra de linha que a loja escreveu no
   * modelo sem obrigar a transformar cada linha num `<p>`. É a mesma decisão
   * do PDF da conversa, onde a quebra é preservada de propósito porque é ela
   * que separa parágrafo.
   */
  const html =
    `<div style="margin:0;padding:24px;background:#F5F3EF">` +
    `<table role="presentation" cellpadding="0" cellspacing="0" border="0" ` +
    `style="max-width:520px;margin:0 auto;background:#FFFFFF;border:1px solid #E5E2DA;` +
    `border-radius:8px"><tr><td style="padding:24px;` +
    `font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;` +
    `font-size:15px;line-height:1.6;color:#1A1A1A">` +
    `<div style="white-space:pre-line">${escaparHtml(corpo)}</div>` +
    rodapeHtml +
    `</td></tr></table></div>`;

  return { assunto, texto: corpo + rodapeTexto, html };
};
