/**
 * O texto de um CSV, com a codificação certa.
 *
 * O `XLSX.readFile` lê CSV sem BOM como latin1: um arquivo UTF-8 (Google
 * Planilhas, LibreOffice, sistemas web) chega com "CÓDIGO" virando "CÃ\x93DIGO",
 * e nenhuma coluna acentuada casa — a Fast Buy Cell (empresa 100) teve os 57
 * itens recusados como "sem código" em 2026-12-03. UTF-8 válido é lido como
 * UTF-8; o resto é o CSV do Excel em português, Windows-1252.
 */
const BOM = String.fromCharCode(0xfeff);

export const textoDoCsv = (buf: Buffer): string => {
  try {
    const texto = new TextDecoder("utf-8", { fatal: true }).decode(buf);
    return texto.startsWith(BOM) ? texto.slice(1) : texto;
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
};
