/**
 * Cabeçalho de mídia do template, do lado da tela.
 *
 * Os limites e os tipos são os mesmos do backend
 * (`helpers/cabecalhoDeMidiaDoTemplate.ts`), e a duplicação é a de sempre entre
 * os dois builds: não podem se importar. Aqui existe para avisar ANTES de subir
 * — um MP4 de 40 MB recusado só depois do upload é o cliente esperando de graça.
 */

/** Tetos da Meta, por formato. */
export const LIMITES = {
  IMAGE: 5 * 1024 * 1024,
  VIDEO: 16 * 1024 * 1024,
  DOCUMENT: 100 * 1024 * 1024,
};

const MIMES = {
  IMAGE: ["image/jpeg", "image/png"],
  VIDEO: ["video/mp4", "video/3gpp"],
  DOCUMENT: ["application/pdf"],
};

/** O formato do arquivo escolhido, ou null se a Meta não aceita o tipo. */
export const formatoDoArquivo = (arquivo) => {
  const mime = String(arquivo?.type || "").toLowerCase().split(";")[0].trim();
  return Object.keys(MIMES).find((f) => MIMES[f].includes(mime)) || null;
};

/** Como o formato aparece na tela. */
export const rotuloDoFormato = (formato) =>
  ({ IMAGE: "foto", VIDEO: "vídeo", DOCUMENT: "PDF" }[formato] || "arquivo");

/** O que impede de usar este arquivo, ou "" quando está tudo certo. */
export const erroDoArquivoDeCabecalho = (arquivo) => {
  if (!arquivo) return "Escolha o arquivo do cabeçalho.";
  const formato = formatoDoArquivo(arquivo);
  if (!formato) return "A Meta aceita JPG, PNG, MP4 ou PDF no cabeçalho.";
  if ((arquivo.size || 0) > LIMITES[formato]) {
    const mb = Math.round(LIMITES[formato] / (1024 * 1024));
    return `O limite da Meta para ${rotuloDoFormato(formato)} é ${mb} MB.`;
  }
  return "";
};
