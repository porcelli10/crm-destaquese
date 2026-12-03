import fs from "fs";
import XLSX from "xlsx";

import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import SincronizarEstoqueService, {
  ResumoDaSincronizacao
} from "./SincronizarEstoqueService";
import {
  nomeComVariacoes,
  normalizarProdutoExterno,
  ProdutoExterno
} from "./produtoExterno";

/*
 * Alimenta o estoque por planilha.
 *
 * ## CSV e Excel pela mesma porta
 *
 * O `xlsx` já estava no projeto (é o que importa lista de contatos) e lê CSV,
 * XLS e XLSX com a mesma chamada. Um parser de CSV escrito à mão erraria
 * exatamente onde o do lojista costuma doer: campo com vírgula dentro de
 * aspas, BOM do Excel na primeira célula e ponto e vírgula como separador —
 * que é o que o Excel em português gera por padrão.
 *
 * ## Por que a planilha não morre no primeiro erro
 *
 * Linha ruim (sem código, sem nome) é CONTADA e pulada, não fatal. Uma
 * planilha de 4.000 linhas com três defeituosas é o caso normal; recusar o
 * arquivo inteiro obrigaria o lojista a caçar a linha errada sem nenhuma
 * pista de qual é.
 */

const LIMITE_DE_LINHAS = 20000;

interface Request {
  companyId: number;
  file: Express.Multer.File;
  userId?: number | null;
  atualizarPrecos?: boolean;
  atualizarNomes?: boolean;
  criarNovos?: boolean;
  simular?: boolean;
}

/**
 * O texto de um CSV, com a codificação certa.
 *
 * O `XLSX.readFile` lê CSV sem BOM como latin1: um arquivo UTF-8 (Google
 * Planilhas, LibreOffice, sistemas web) chega com "CÓDIGO" virando "CÃ\x93DIGO",
 * e nenhuma coluna acentuada casa — a Fast Buy Cell (empresa 100) teve os 57
 * itens recusados como "sem código" em 2026-12-03. UTF-8 válido é lido como
 * UTF-8; o resto é o CSV do Excel em português, Windows-1252.
 */
export const textoDoCsv = (buf: Buffer): string => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf).replace(/^﻿/, "");
  } catch {
    return new TextDecoder("windows-1252").decode(buf);
  }
};

/** As linhas da primeira aba, como objetos com o cabeçalho por chave. */
export const lerPlanilha = (caminho: string): any[] => {
  let workbook: XLSX.WorkBook;

  try {
    const ehTexto = /\.(csv|txt)$/i.test(caminho);
    workbook = ehTexto
      ? XLSX.read(textoDoCsv(fs.readFileSync(caminho)), {
          type: "string",
          cellDates: false,
          raw: false
        })
      : XLSX.readFile(caminho, { cellDates: false, raw: false });
  } catch (err: any) {
    logger.error(`[estoque:planilha] falha ao abrir ${caminho}: ${err.message}`);
    throw new AppError(
      "Não consegui ler o arquivo. Envie um CSV, XLS ou XLSX exportado do seu sistema."
    );
  }

  const primeira = workbook.SheetNames[0];
  if (!primeira) {
    throw new AppError("A planilha está vazia.");
  }

  const linhas: any[] = XLSX.utils.sheet_to_json(workbook.Sheets[primeira], {
    header: 0,
    defval: null,
    // `""` em célula vazia e não `undefined`: assim uma coluna existente e em
    // branco continua sendo reconhecida como coluna, e a tela consegue dizer
    // "a coluna de saldo veio vazia" em vez de "não tem coluna de saldo".
    blankrows: false
  });

  if (linhas.length > LIMITE_DE_LINHAS) {
    throw new AppError(
      `A planilha tem ${linhas.length} linhas, acima do limite de ${LIMITE_DE_LINHAS}. Divida o arquivo.`
    );
  }

  return linhas;
};

const ImportarPlanilhaDeEstoqueService = async ({
  companyId,
  file,
  userId = null,
  atualizarPrecos = true,
  atualizarNomes = false,
  criarNovos = true,
  simular = false
}: Request): Promise<
  ResumoDaSincronizacao & { colunas: string[]; semPreco: number }
> => {
  if (!file?.path) {
    throw new AppError("Nenhum arquivo enviado.");
  }

  const linhas = lerPlanilha(file.path);

  if (!linhas.length) {
    throw new AppError("A planilha não tem nenhuma linha de dados.");
  }

  const colunas = Object.keys(linhas[0] || {});
  // O arquivo é apagado no fim: sem as colunas no log, "nada entrou" não
  // tem como ser diagnosticado depois.
  logger.info(
    `[estoque:planilha] empresa ${companyId}: colunas ${JSON.stringify(colunas)}`
  );
  const itens: ProdutoExterno[] = linhas.map(linha => {
    const item = normalizarProdutoExterno(linha);
    return { ...item, nome: nomeComVariacoes(linha, item.nome) };
  });

  /*
   * Linhas sem preço de venda reconhecido. Todas sem preço = a coluna de preço
   * não foi achada: a tela avisa em vez de mostrar "0 atualizados" calado.
   */
  const semPreco = itens.filter(item => item.precoVenda === null).length;

  const resumo = await SincronizarEstoqueService({
    companyId,
    itens,
    origem: "planilha",
    userId,
    atualizarPrecos,
    atualizarNomes,
    criarNovos,
    simular
  });

  /*
   * O arquivo é apagado depois de lido: ele é insumo de uma operação, não
   * mídia de conversa. `public/` é o bind mount das mídias e entra no backup
   * — encher aquilo com planilhas de 4.000 linhas a cada importação faria o
   * backup crescer por lixo. Falhar em apagar não derruba a importação.
   */
  try {
    fs.unlinkSync(file.path);
  } catch (err: any) {
    logger.warn(`[estoque:planilha] não apaguei ${file.path}: ${err.message}`);
  }

  return { ...resumo, colunas, semPreco };
};

export default ImportarPlanilhaDeEstoqueService;
