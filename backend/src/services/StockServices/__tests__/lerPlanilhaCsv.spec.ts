import fs from "fs";
import os from "os";
import path from "path";

import { lerPlanilha, textoDoCsv } from "../ImportarPlanilhaDeEstoqueService";

const gravar = (nome: string, conteudo: Buffer): string => {
  const caminho = path.join(os.tmpdir(), `${Date.now()}-${nome}`);
  fs.writeFileSync(caminho, conteudo);
  return caminho;
};

describe("CSV com acento no cabeçalho", () => {
  const texto = "CÓDIGO;PRODUTO;PREÇO\n001;Tela A11;150,00\n";

  it("lê CSV em UTF-8 sem BOM (caso da Fast Buy Cell)", () => {
    const linhas = lerPlanilha(gravar("utf8.csv", Buffer.from(texto, "utf8")));
    expect(Object.keys(linhas[0])).toEqual(["CÓDIGO", "PRODUTO", "PREÇO"]);
  });

  it("lê CSV em Windows-1252 (Excel em português)", () => {
    const linhas = lerPlanilha(gravar("ansi.csv", Buffer.from(texto, "latin1")));
    expect(Object.keys(linhas[0])).toEqual(["CÓDIGO", "PRODUTO", "PREÇO"]);
  });

  it("tira o BOM do UTF-8", () => {
    const comBom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(texto, "utf8")]);
    expect(textoDoCsv(comBom).startsWith("CÓDIGO")).toBe(true);
  });
});
