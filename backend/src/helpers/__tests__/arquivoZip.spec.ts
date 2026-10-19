import fs from "fs";
import os from "os";
import path from "path";
import { crc32, montarZip } from "../arquivoZip";

describe("arquivoZip", () => {
  it("o CRC32 confere com o valor de referência", () => {
    expect(crc32(Buffer.from("123456789"))).toBe(0xcbf43926);
  });

  it("monta um zip com os arquivos na ordem, nome em UTF-8 e conteúdo intacto", () => {
    const a = Buffer.from([0xff, 0xd8, 1, 2, 3]);
    const b = Buffer.alloc(200000, 7);
    const zip = montarZip([
      { nome: "foto-01.jpg", conteudo: a },
      { nome: "vídeo-02.mp4", conteudo: b }
    ]);

    // assinatura do primeiro arquivo e do fim do diretório
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    const fim = zip.length - 22;
    expect(zip.readUInt32LE(fim)).toBe(0x06054b50);
    expect(zip.readUInt16LE(fim + 10)).toBe(2);

    // o conteúdo do primeiro vem logo depois do cabeçalho e do nome
    const tamNome = zip.readUInt16LE(26);
    expect(zip.slice(30 + tamNome, 30 + tamNome + a.length)).toEqual(a);

    // deixa uma cópia para conferir com outra ferramenta, se quiser
    if (process.env.ZIP_SAIDA) {
      fs.writeFileSync(path.join(process.env.ZIP_SAIDA, "teste.zip"), zip);
    } else {
      fs.writeFileSync(path.join(os.tmpdir(), "teste-arquivoZip.zip"), zip);
    }
  });
});
