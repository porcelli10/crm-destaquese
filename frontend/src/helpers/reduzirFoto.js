/**
 * Reduz uma foto antes do upload: lado maior em 1600px, JPEG 0,82.
 *
 * Mesma razão do `redimensionarImagem` (avatar): o backend não tem `sharp`,
 * e uma foto de celular de 4–8 MB iria inteira para o disco e para dentro do
 * termo em PDF. Aqui NÃO recorta: a foto do aparelho é prova do estado dele,
 * e cortar a borda poderia esconder justamente o arranhão.
 *
 * Sai sempre JPEG, que é um dos dois formatos que o PDFKit desenha. O
 * navegador já aplica a orientação do EXIF ao desenhar no canvas, então a foto
 * tirada de pé não sai deitada.
 *
 * Aceita File, Blob ou um <canvas> (a captura da webcam).
 * @returns {Promise<Blob>}
 */

const LADO_MAXIMO = 1600;
const QUALIDADE = 0.82;

const doCanvas = (origem, largura, altura) =>
  new Promise((resolve, reject) => {
    const escala = Math.min(1, LADO_MAXIMO / Math.max(largura, altura));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(largura * escala);
    canvas.height = Math.round(altura * escala);
    const ctx = canvas.getContext("2d");
    // Fundo branco: PNG com transparência viraria preto no JPEG.
    ctx.fillStyle = "#FFFFFF";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(origem, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error("ERR_IMAGE_RESIZE_FAILED"))),
      "image/jpeg",
      QUALIDADE
    );
  });

export default function reduzirFoto(arquivo) {
  if (arquivo instanceof HTMLCanvasElement) {
    return doCanvas(arquivo, arquivo.width, arquivo.height);
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(arquivo);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      doCanvas(img, img.naturalWidth, img.naturalHeight).then(resolve, reject);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      // HEIC do iPhone no Chrome do Windows é o caso comum.
      reject(new Error("ERR_IMAGE_INVALID"));
    };
    img.src = url;
  });
}
