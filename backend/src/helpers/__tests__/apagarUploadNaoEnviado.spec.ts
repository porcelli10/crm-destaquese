import fs from "fs";
import os from "os";
import path from "path";

import {
  apagarUploadNaoEnviado,
  limparMidiaDoEnvioFalho
} from "../apagarUploadNaoEnviado";

jest.mock("../../models/Message", () => ({ __esModule: true, default: { count: jest.fn() } }));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Message = require("../../models/Message").default;


/*
 * A pasta pública é resolvida a partir do `__dirname` do helper, então os
 * testes escrevem DENTRO dela — é a única forma de exercitar a guarda de
 * caminho sem falseá-la com um mock que a tornaria decorativa.
 */
const PASTA_PUBLICA = path.resolve(__dirname, "..", "..", "..", "public");

const criarArquivo = (nome: string, bytes = 32): string => {
  fs.mkdirSync(PASTA_PUBLICA, { recursive: true });
  const alvo = path.join(PASTA_PUBLICA, nome);
  fs.writeFileSync(alvo, Buffer.alloc(bytes));
  return alvo;
};

describe("apagarUploadNaoEnviado", () => {
  const criados: string[] = [];

  afterEach(() => {
    while (criados.length) {
      const f = criados.pop() as string;
      if (fs.existsSync(f)) fs.unlinkSync(f);
    }
  });

  it("apaga o arquivo que o envio deixou para trás", () => {
    const alvo = criarArquivo(`teste-orfao-${Date.now()}.mp4`);
    criados.push(alvo);

    expect(apagarUploadNaoEnviado(alvo)).toBe(true);
    expect(fs.existsSync(alvo)).toBe(false);
  });

  /*
   * Caso NORMAL, não erro: a conversão para nota de voz apaga o original assim
   * que o `.ogg` fica pronto, então numa falha posterior o `media.path` do
   * controller já não existe.
   */
  it("arquivo que já sumiu devolve false, sem explodir", () => {
    const alvo = path.join(PASTA_PUBLICA, `nao-existe-${Date.now()}.ogg`);
    expect(apagarUploadNaoEnviado(alvo)).toBe(false);
  });

  it("caminho vazio ou nulo não faz nada", () => {
    expect(apagarUploadNaoEnviado(undefined)).toBe(false);
    expect(apagarUploadNaoEnviado(null)).toBe(false);
    expect(apagarUploadNaoEnviado("")).toBe(false);
  });

  /*
   * O nome vem do `originalname` mandado pelo navegador e o `config/upload.ts`
   * só troca `/` e espaço. Um valor hostil não pode virar um unlink em
   * qualquer lugar do disco.
   */
  it("RECUSA apagar fora da pasta pública", () => {
    const fora = path.join(os.tmpdir(), `nao-deve-sumir-${Date.now()}.txt`);
    fs.writeFileSync(fora, "x");

    expect(apagarUploadNaoEnviado(fora)).toBe(false);
    expect(fs.existsSync(fora)).toBe(true);

    fs.unlinkSync(fora);
  });

  it("RECUSA subir de pasta com ..", () => {
    const fora = path.join(os.tmpdir(), `escape-${Date.now()}.txt`);
    fs.writeFileSync(fora, "x");

    const travessia = path.join(PASTA_PUBLICA, "..", "..", path.basename(fora));
    apagarUploadNaoEnviado(travessia);

    expect(fs.existsSync(fora)).toBe(true);
    fs.unlinkSync(fora);
  });
});

describe("limparMidiaDoEnvioFalho", () => {
  beforeEach(() => Message.count.mockReset());

  it("limpa a mídia do envio que falhou", async () => {
    Message.count.mockResolvedValue(0);
    const alvo = criarArquivo(`teste-falha-${Date.now()}.mp4`, 1024);

    await limparMidiaDoEnvioFalho(
      { path: alvo, originalname: "video.mp4" },
      "vídeo acima de 16 MB"
    );

    expect(fs.existsSync(alvo)).toBe(false);
  });

  /*
   * O dedup faz 500 destinatários dividirem UM arquivo. O 501º envio
   * falhando não pode apagar a mídia dos 500 que deram certo.
   */
  it("NÃO apaga arquivo que outra mensagem já usa", async () => {
    Message.count.mockResolvedValue(37);
    const alvo = criarArquivo(`compartilhado-${Date.now()}.mp4`, 1024);

    await limparMidiaDoEnvioFalho({ path: alvo }, "falhou");

    expect(fs.existsSync(alvo)).toBe(true);
  });

  it("na dúvida NÃO apaga: falha ao consultar preserva o arquivo", async () => {
    Message.count.mockRejectedValue(new Error("banco fora"));
    const alvo = criarArquivo(`duvida-${Date.now()}.mp4`, 1024);

    await limparMidiaDoEnvioFalho({ path: alvo }, "falhou");

    expect(fs.existsSync(alvo)).toBe(true);
  });

  it("mídia sem caminho não quebra", async () => {
    await expect(limparMidiaDoEnvioFalho(undefined, "x")).resolves.toBeUndefined();
    await expect(limparMidiaDoEnvioFalho({}, "x")).resolves.toBeUndefined();
  });
});
