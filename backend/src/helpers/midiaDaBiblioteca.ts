/**
 * O que a biblioteca de mídia aceita, e como um arquivo vira um `mediaType`.
 *
 * A regra mora aqui, e não no controller, porque ela é usada em três pontos —
 * o upload, o seletor da tela e o envio do passo — e nos três a resposta tem de
 * ser a mesma. Uma segunda régua divergiria justamente no caso raro (um `.oga`,
 * um `.webp`), e o sintoma seria "cadastrei e não aparece no seletor".
 */

export type TipoDeMidia = "image" | "audio" | "video" | "document";

/**
 * Deriva o tipo a partir do mimetype.
 *
 * `document` é o padrão de propósito: o que não é imagem, áudio nem vídeo ainda
 * pode ser enviado (um PDF de tabela de preços é caso legítimo num funil), e
 * recusar o desconhecido barraria arquivo bom por causa de um mimetype que o
 * navegador não soube nomear.
 */
export const tipoDeMidia = (mimetype?: string | null): TipoDeMidia => {
  const primario = String(mimetype || "")
    .split("/")[0]
    .toLowerCase();

  if (primario === "image") return "image";
  if (primario === "audio") return "audio";
  if (primario === "video") return "video";

  return "document";
};

/**
 * Teto por arquivo, em bytes.
 *
 * 16 MB não é número redondo escolhido no olho: é **o limite de vídeo da Cloud
 * API**, o mesmo que em 2026-08-28 encheu 61% da pasta de mídia com 522 cópias
 * de um vídeo recusado. Um arquivo maior que isso é cadastrado, ocupa disco, e
 * o passo falha em toda execução do funil — o pior formato de defeito aqui,
 * porque a falha acontece longe de quem subiu o arquivo.
 *
 * Vídeo acima do teto ainda pode entrar: quem comprime é
 * `prepararMidiaParaEnvio`, no upload, e é o tamanho DEPOIS dele que vale.
 */
export const TAMANHO_MAXIMO = 16 * 1024 * 1024;

/**
 * O que a Cloud API aceita como ÁUDIO, já em forma canônica.
 *
 * A comparação da Meta é pela string exata, e `audio/mp3` — que é o rótulo que
 * o gravador do painel usa — **não está na lista dela**: o canônico de MP3 é
 * `audio/mpeg` (RFC 3003). Quem normaliza é `helpers/mimetypeDaMeta`, e esta
 * lista existe só para a tela saber o que oferecer.
 */
export const AUDIO_ACEITO = [
  "audio/aac",
  "audio/mp4",
  "audio/mpeg",
  "audio/amr",
  "audio/ogg",
  "audio/opus"
];

/**
 * O áudio da biblioteca já está no formato de NOTA DE VOZ?
 *
 * Importa porque o áudio de um funil deve chegar como nota de voz, não como
 * arquivo anexado — é o que faz a mensagem soar como alguém falando em vez de
 * um documento. A conversão acontece UMA vez, no cadastro, e não a cada envio:
 * converter no envio custaria ffmpeg por disparo e, pior, o caminho de
 * conversão do sender **apaga o arquivo original** — o que destruiria a
 * biblioteca no primeiro uso.
 */
export const ehNotaDeVozPronta = (mimetype?: string | null): boolean =>
  /^audio\/(ogg|opus)/i.test(String(mimetype || ""));
