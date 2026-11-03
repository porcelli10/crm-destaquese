/**
 * O arquivo que um template com cabeçalho de mídia levou, para o HISTÓRICO.
 *
 * O cliente recebe o template com o documento (ou a imagem, ou o vídeo) no
 * cabeçalho — a Meta nem entrega o template sem ele. Mas o registro no CRM era
 * sempre `mediaType: "conversation"` com o corpo, e o balão ficava "Segue em
 * anexo a sua ordem de serviço" SEM anexo nenhum. Quem olha o atendimento
 * conclui que o arquivo não foi, e reenvia (Oficial TI, O.S. 0036, 30/10–01/11:
 * três reenvios). Medido em 2026-11-03: 67 O.S. por template em 30 dias, em 3
 * empresas, todas sem o PDF no histórico.
 *
 * Só o nome do arquivo em `public/`, como `Message.mediaUrl` guarda — o getter
 * monta a URL. É o mesmo arquivo que subiu para a Meta: o PDF que o envio da
 * O.S. acabou de gerar, ou o `TemplateMedia.fileName` do cabeçalho cadastrado.
 */
export interface MidiaDoHistorico {
  mediaType: "image" | "video" | "document";
  fileName: string;
}

/** `IMAGE` | `VIDEO` | `DOCUMENT` do cadastro → o `mediaType` que a tela desenha. */
export const midiaDoCabecalhoCadastrado = (
  format: string | null | undefined,
  fileName: string | null | undefined
): MidiaDoHistorico | undefined => {
  if (!fileName) return undefined;

  const f = String(format || "").toUpperCase();
  if (f === "IMAGE") return { mediaType: "image", fileName };
  if (f === "VIDEO") return { mediaType: "video", fileName };
  if (f === "DOCUMENT") return { mediaType: "document", fileName };

  return undefined;
};

/** Os campos de `Messages` para o registro: com arquivo, ou o texto puro de antes. */
export const camposDeMidiaDoHistorico = (
  midia?: MidiaDoHistorico
): { mediaType: string; mediaUrl?: string } =>
  midia?.fileName
    ? { mediaType: midia.mediaType, mediaUrl: midia.fileName }
    : { mediaType: "conversation" };
