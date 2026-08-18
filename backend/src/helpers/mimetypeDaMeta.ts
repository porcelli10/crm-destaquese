/**
 * A Cloud API recusa o upload por uma lista FECHADA de mimetypes, comparando a
 * string exata. Vários apelidos que descrevem o MESMO formato de arquivo ficam
 * de fora dessa lista — e o navegador manda justamente eles.
 *
 * O caso que motivou este helper (2026-08-18): o gravador do painel
 * (`mic-recorder-to-mp3`) rotula o blob como **`audio/mp3`**. O arquivo é um
 * MP3 perfeito, mas o mimetype canônico de MP3 é `audio/mpeg` (RFC 3003) — e a
 * Meta só conhece esse. Resultado: todo áudio gravado no painel voltava com
 * `(#100) Param file must be a file with one of the following types: ...
 * Received file of type 'audio/mp3'`, no canal oficial.
 *
 * `image/jpg` é o mesmo caso e igualmente comum: o canônico é `image/jpeg`.
 *
 * **Só entra aqui apelido do mesmo formato.** Não traduza container por
 * container parecido: `audio/webm` NÃO é `audio/ogg`, e renomear faria a Meta
 * aceitar o upload e entregar ao cliente um áudio que não toca — falha muito
 * pior do que a recusa, porque é silenciosa.
 */
const APELIDOS: Record<string, string> = {
  // MP3 — o mesmo arquivo com meia dúzia de nomes históricos
  "audio/mp3": "audio/mpeg",
  "audio/mpg": "audio/mpeg",
  "audio/mpeg3": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/x-mpg": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/x-mpeg-3": "audio/mpeg",
  // M4A é um MP4 só com a trilha de áudio
  "audio/m4a": "audio/mp4",
  "audio/x-m4a": "audio/mp4",
  "audio/x-aac": "audio/aac",
  "audio/x-ogg": "audio/ogg",
  // JPEG
  "image/jpg": "image/jpeg",
  "image/pjpeg": "image/jpeg",
  "image/x-jpeg": "image/jpeg",
  "image/x-png": "image/png",
  "video/3gp": "video/3gpp",
  "application/x-pdf": "application/pdf"
};

/**
 * Devolve o mimetype na grafia que a Cloud API conhece.
 *
 * Também descarta os parâmetros (`audio/ogg; codecs=opus` → `audio/ogg`): a
 * comparação da Meta é pela string inteira, então o parâmetro derruba um tipo
 * que ela aceitaria.
 *
 * Mimetype desconhecido volta como veio — não é papel deste helper adivinhar
 * formato, e engolir o desconhecido esconderia o erro real.
 */
export const mimetypeDaMeta = (mimetype?: string): string => {
  if (!mimetype) return "";

  const semParametros = mimetype.split(";")[0].trim().toLowerCase();

  return APELIDOS[semParametros] || semParametros;
};

export default mimetypeDaMeta;
