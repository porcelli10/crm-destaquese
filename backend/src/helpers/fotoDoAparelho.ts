/*
 * Regras das fotos do aparelho usado (compra e venda).
 *
 * As fotos vão anexadas ao termo em PDF, e o PDFKit só desenha JPEG e PNG.
 * Por isso a lista é curta, e o tipo é decidido pelos BYTES do arquivo, não
 * pelo mimetype que o navegador declarou: um HEIC rotulado de image/jpeg
 * passaria pelo upload e só quebraria na hora de gerar o termo.
 *
 * Quem reduz a foto é o navegador (`frontend/src/helpers/reduzirFoto.js`): a
 * imagem do backend não tem `sharp`. O teto daqui é a rede para quem chamar a
 * rota direto.
 */

export type EtapaDaFoto = "compra" | "venda";

export const ETAPAS: EtapaDaFoto[] = ["compra", "venda"];

/** Fotos por etapa. O anexo do termo cabe numa página com 9. */
export const MAX_FOTOS_POR_ETAPA = 9;

/** Por arquivo. Uma foto reduzida a 1600px sai com 200–500 KB. */
export const MAX_BYTES_DA_FOTO = 3 * 1024 * 1024;

export const ehEtapa = (v: any): v is EtapaDaFoto => ETAPAS.includes(v);

/** "jpg" | "png" pelo começo do arquivo; null para qualquer outra coisa. */
export const tipoDaImagem = (buffer: Buffer | null | undefined): "jpg" | "png" | null => {
  if (!buffer || buffer.length < 8) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "jpg";
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return "png";
  }
  return null;
};

/**
 * A etapa aceita foto nova? Compra: enquanto o aparelho não foi cancelado (a
 * foto pode ser tirada depois de registrar). Venda: só depois da venda.
 * Devolve o motivo da recusa, ou null.
 */
export const motivoParaRecusarFoto = (
  status: string,
  etapa: EtapaDaFoto,
  fotosNaEtapa: number,
  novas: number
): string | null => {
  if (status === "cancelado") return "Este aparelho foi cancelado.";
  if (etapa === "venda" && status !== "vendido") {
    return "As fotos da venda entram depois de registrar a venda.";
  }
  if (novas < 1) return "Escolha ao menos uma foto.";
  if (fotosNaEtapa + novas > MAX_FOTOS_POR_ETAPA) {
    const resta = Math.max(MAX_FOTOS_POR_ETAPA - fotosNaEtapa, 0);
    return resta
      ? `Cabem mais ${resta} foto(s) na ${etapa} (máximo ${MAX_FOTOS_POR_ETAPA}).`
      : `A ${etapa} já tem ${MAX_FOTOS_POR_ETAPA} fotos, o máximo.`;
  }
  return null;
};
