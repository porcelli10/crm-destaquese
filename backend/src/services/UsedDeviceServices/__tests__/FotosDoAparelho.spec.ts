import fs from "fs";
import os from "os";
import path from "path";
import zlib from "zlib";

import {
  MAX_FOTOS_POR_ETAPA,
  motivoParaRecusarFoto,
  tipoDaImagem
} from "../../../helpers/fotoDoAparelho";
import { termoDeCompra, termoDeVenda } from "../TermosDoAparelhoPdf";

/** PNG de verdade (2x2, vermelho), montado à mão para o PDFKit abrir. */
const pngDeTeste = (): Buffer => {
  const crcTabela = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const b of buf) c = crcTabela[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const pedaco = (tipo: string, dados: Buffer) => {
    const tamanho = Buffer.alloc(4);
    tamanho.writeUInt32BE(dados.length);
    const corpo = Buffer.concat([Buffer.from(tipo, "ascii"), dados]);
    const soma = Buffer.alloc(4);
    soma.writeUInt32BE(crc(corpo));
    return Buffer.concat([tamanho, corpo, soma]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(2, 0);
  ihdr.writeUInt32BE(2, 4);
  ihdr[8] = 8; // bits
  ihdr[9] = 2; // RGB
  const linha = Buffer.from([0, 255, 0, 0, 255, 0, 0]);
  const cru = Buffer.concat([linha, linha]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pedaco("IHDR", ihdr),
    pedaco("IDAT", zlib.deflateSync(cru)),
    pedaco("IEND", Buffer.alloc(0))
  ]);
};

const paginas = (pdf: Buffer) => (pdf.toString("latin1").match(/\/Type \/Page\b/g) || []).length;

const aparelho: any = {
  number: 4,
  status: "vendido",
  model: "iPhone 12",
  imei1: "490154203237518",
  purchasePrice: "500.00",
  salePrice: "900.00",
  warrantyDays: 90
};
const loja = { nome: "Oficial TI", cidade: null, logoPath: null, cor: null };

describe("fotos do aparelho usado", () => {
  it("reconhece JPEG e PNG pelos bytes, e só eles", () => {
    expect(tipoDaImagem(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0]))).toBe("jpg");
    expect(tipoDaImagem(pngDeTeste())).toBe("png");
    // HEIC do iPhone: "ftypheic" no começo
    expect(tipoDaImagem(Buffer.from("....ftypheic....", "ascii"))).toBeNull();
    expect(tipoDaImagem(Buffer.alloc(0))).toBeNull();
    expect(tipoDaImagem(null)).toBeNull();
  });

  it("foto da venda só depois de vender; nada em aparelho cancelado; teto por etapa", () => {
    expect(motivoParaRecusarFoto("disponivel", "compra", 0, 2)).toBeNull();
    expect(motivoParaRecusarFoto("vendido", "compra", 0, 1)).toBeNull();
    expect(motivoParaRecusarFoto("disponivel", "venda", 0, 1)).toMatch(/depois de registrar a venda/);
    expect(motivoParaRecusarFoto("vendido", "venda", 0, 1)).toBeNull();
    expect(motivoParaRecusarFoto("cancelado", "compra", 0, 1)).toMatch(/cancelado/);
    expect(motivoParaRecusarFoto("disponivel", "compra", 0, 0)).toMatch(/ao menos uma/);
    expect(motivoParaRecusarFoto("disponivel", "compra", MAX_FOTOS_POR_ETAPA - 1, 2)).toMatch(/Cabem mais 1/);
    expect(motivoParaRecusarFoto("disponivel", "compra", MAX_FOTOS_POR_ETAPA, 1)).toMatch(/o máximo/);
  });

  it("o termo ganha uma página de anexo com as fotos, e sem foto continua igual", async () => {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "fotos-aparelho-"));
    const foto = path.join(pasta, "a.png");
    fs.writeFileSync(foto, pngDeTeste());

    const semFoto = await termoDeCompra(aparelho, loja);
    const comFoto = await termoDeCompra(aparelho, loja, [foto, foto, foto, foto]);
    const vendaComFoto = await termoDeVenda(aparelho, loja, [foto]);

    expect(paginas(comFoto)).toBe(paginas(semFoto) + 1);
    expect(comFoto.toString("latin1")).toContain("/Subtype /Image");
    expect(semFoto.toString("latin1")).not.toContain("/Subtype /Image");
    expect(vendaComFoto.toString("latin1")).toContain("/Subtype /Image");
  });

  it("arquivo que não abre não derruba o termo", async () => {
    const pdf = await termoDeCompra(aparelho, loja, [path.join(os.tmpdir(), "nao-existe.jpg")]);
    expect(pdf.slice(0, 4).toString()).toBe("%PDF");
  });
});
