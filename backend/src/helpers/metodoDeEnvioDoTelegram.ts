/**
 * Qual método da Bot API usar para um arquivo, e em que campo ele vai.
 *
 * - Nota de voz só toca como voz em Ogg/Opus (`sendVoice`); o resto do áudio
 *   vai como arquivo de música (`sendAudio`).
 * - Foto: só JPEG e PNG. WebP e GIF como foto são recusados ou perdem o
 *   movimento, então vão como documento.
 * - Vídeo: só MP4 toca no player.
 */
export const metodoDeEnvioDoTelegram = (
  mimetype: string,
  ehVoz: boolean
): { metodo: string; campo: string } => {
  const m = (mimetype || "").toLowerCase();
  if (ehVoz) return { metodo: "sendVoice", campo: "voice" };
  if (m === "image/jpeg" || m === "image/jpg" || m === "image/png") {
    return { metodo: "sendPhoto", campo: "photo" };
  }
  if (m === "video/mp4") return { metodo: "sendVideo", campo: "video" };
  if (m.startsWith("audio/")) return { metodo: "sendAudio", campo: "audio" };
  return { metodo: "sendDocument", campo: "document" };
};

export default metodoDeEnvioDoTelegram;
