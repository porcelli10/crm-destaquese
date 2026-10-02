/**
 * O que um template aprovado tem ALÉM do corpo — cabeçalho de mídia, rodapé e
 * botões —, do lado da tela.
 *
 * Existe porque campanha de WhatsApp só sai por template, e a mídia (imagem,
 * vídeo, PDF) só pode ir no CABEÇALHO dele. Quem decide se aquele template
 * pede mídia é o formato que a própria Meta guardou no modelo aprovado: o
 * campo existe ou não, e a Meta recusa (132012) tanto a falta quanto o excesso.
 */

const componente = (template, tipo) =>
  template?.components?.find((c) => String(c.type).toUpperCase() === tipo);

/** O formato do cabeçalho no vocabulário da biblioteca de mídia. */
const FORMATO_PARA_TIPO = {
  IMAGE: "image",
  VIDEO: "video",
  DOCUMENT: "document",
};

/**
 * `image` | `video` | `document` quando o template tem cabeçalho de MÍDIA; senão
 * `null` (sem cabeçalho, ou cabeçalho de texto/localização — esses não pedem
 * arquivo).
 */
export const tipoDoCabecalhoDeMidia = (template) => {
  const formato = String(componente(template, "HEADER")?.format || "").toUpperCase();
  return FORMATO_PARA_TIPO[formato] || null;
};

export const rodapeDoTemplate = (template) =>
  componente(template, "FOOTER")?.text || "";

/** Os rótulos dos botões, na ordem em que aparecem. */
export const botoesDoTemplate = (template) =>
  (componente(template, "BUTTONS")?.buttons || [])
    .map((b) => b.text)
    .filter(Boolean);

const MARCADOR = /\{\{\s*(\d+)\s*\}\}/g;

/**
 * Como cada `{{n}}` aparece na PRÉVIA da campanha.
 *
 * Aqui não há um contato só: o valor muda a cada envio. Texto fixo mostra o
 * texto; o que vem do contato mostra um marcador entre colchetes ("[primeiro
 * nome]"), que é honesto — dizer um nome inventado afirmaria um envio que não
 * existe. Variável ainda sem configuração fica como `{{n}}`: apagá-la deixaria
 * uma frase que parece pronta e não está.
 */
const ROTULO_DO_CAMPO = {
  primeiroNome: "[primeiro nome]",
  nome: "[nome do contato]",
  numero: "[número do contato]",
};

export const previaDaMensagem = (template, configuracao = {}) => {
  const texto = componente(template, "BODY")?.text || "";
  if (!texto) return "";

  return texto.replace(MARCADOR, (marcador, numero) => {
    const config = configuracao?.[numero];
    if (!config) return marcador;

    if (config.origem === "fixo") {
      const valor = String(config.valor || "").trim();
      return valor || marcador;
    }

    return ROTULO_DO_CAMPO[config.campo] || marcador;
  });
};
