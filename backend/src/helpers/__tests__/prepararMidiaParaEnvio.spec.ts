import { execFileSync } from "child_process";
import crypto from "crypto";
import fs from "fs";
import path from "path";

import {
  LIMITE_DE_VIDEO_BYTES,
  comprimirVideoSeNecessario,
  deduplicarUpload,
  prepararMidiaParaEnvio,
  videoPrecisaConverter
} from "../prepararMidiaParaEnvio";

const PASTA = path.resolve(__dirname, "..", "..", "..", "public");
const criados: string[] = [];

const escrever = (nome: string, conteudo: Buffer): string => {
  fs.mkdirSync(PASTA, { recursive: true });
  const alvo = path.join(PASTA, nome);
  fs.writeFileSync(alvo, conteudo);
  criados.push(alvo);
  return alvo;
};

afterEach(() => {
  while (criados.length) {
    const f = criados.pop() as string;
    try {
      if (fs.existsSync(f)) fs.unlinkSync(f);
    } catch {
      /* ignora */
    }
  }
});

describe("deduplicarUpload", () => {
  it("renomeia para o hash do conteúdo", () => {
    const alvo = escrever(`dedup-a-${Date.now()}.jpg`, Buffer.from("foto"));
    const media: any = { path: alvo, filename: path.basename(alvo), mimetype: "image/jpeg" };

    expect(deduplicarUpload(media)).toBe(false);

    const esperado = crypto.createHash("sha256").update("foto").digest("hex").slice(0, 32);
    expect(media.filename).toBe(`${esperado}.jpg`);
    expect(fs.existsSync(media.path)).toBe(true);
    criados.push(media.path);
  });

  /*
   * O caso que motivou tudo: o mesmo vídeo mandado para muitos contatos. Antes,
   * 522 destinatários custavam 522 arquivos de 46 MB.
   */
  it("o MESMO conteúdo em dois envios guarda UM arquivo", () => {
    const conteudo = Buffer.from("o video da promocao");
    const um: any = {
      path: escrever(`dedup-1-${Date.now()}.mp4`, conteudo),
      mimetype: "video/mp4"
    };
    const dois: any = {
      path: escrever(`dedup-2-${Date.now()}.mp4`, conteudo),
      mimetype: "video/mp4"
    };

    expect(deduplicarUpload(um)).toBe(false);
    expect(deduplicarUpload(dois)).toBe(true);

    expect(dois.path).toBe(um.path);
    expect(fs.existsSync(um.path)).toBe(true);
    criados.push(um.path);
  });

  it("conteúdos diferentes NÃO colidem", () => {
    const a: any = { path: escrever(`dif-a-${Date.now()}.png`, Buffer.from("aaa")), mimetype: "image/png" };
    const b: any = { path: escrever(`dif-b-${Date.now()}.png`, Buffer.from("bbb")), mimetype: "image/png" };

    deduplicarUpload(a);
    deduplicarUpload(b);

    expect(a.path).not.toBe(b.path);
    criados.push(a.path, b.path);
  });

  /*
   * A gravação do painel vira `.ogg` dentro do sender, que APAGA o original.
   * Dois registros dividindo esse arquivo fariam a conversão de um apagar a
   * mídia do outro.
   */
  it("áudio NÃO é deduplicado", () => {
    const alvo = escrever(`audio-record-site-${Date.now()}.mp3`, Buffer.from("fala"));
    const media: any = { path: alvo, mimetype: "audio/mp3" };

    expect(deduplicarUpload(media)).toBe(false);
    expect(media.path).toBe(alvo);
  });

  it("arquivo que sumiu não derruba o envio", () => {
    const media: any = { path: path.join(PASTA, `sumiu-${Date.now()}.jpg`), mimetype: "image/jpeg" };
    expect(() => deduplicarUpload(media)).not.toThrow();
  });
});

describe("comprimirVideoSeNecessario", () => {
  it("não mexe no que não é vídeo", async () => {
    const alvo = escrever(`doc-${Date.now()}.pdf`, Buffer.alloc(LIMITE_DE_VIDEO_BYTES + 10));
    await expect(
      comprimirVideoSeNecessario({ path: alvo, mimetype: "application/pdf" })
    ).resolves.toBe(false);
    expect(fs.statSync(alvo).size).toBeGreaterThan(LIMITE_DE_VIDEO_BYTES);
  });

  it("vídeo abaixo do limite passa intacto", async () => {
    const alvo = escrever(`pequeno-${Date.now()}.mp4`, Buffer.alloc(1024));
    await expect(
      comprimirVideoSeNecessario({ path: alvo, mimetype: "video/mp4" })
    ).resolves.toBe(false);
    expect(fs.existsSync(alvo)).toBe(true);
  });

  it("arquivo inexistente não lança", async () => {
    await expect(
      comprimirVideoSeNecessario({ path: path.join(PASTA, "nada.mp4"), mimetype: "video/mp4" })
    ).resolves.toBe(false);
  });

  /*
   * O que de fato importa: um vídeo REAL acima de 16 MB tem de caber depois.
   * O teste gera o vídeo com o mesmo ffmpeg que o helper usa, então ele mede o
   * arquivo produzido — não os argumentos passados.
   */
  it("vídeo real acima de 16 MB cabe no limite depois", async () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
    const ffmpeg = require("@ffmpeg-installer/ffmpeg").path;
    const alvo = path.join(PASTA, `grande-${Date.now()}.mp4`);
    criados.push(alvo);

    // rawvideo enche depressa: 1080p a 30fps são ~186 MB por segundo
    execFileSync(ffmpeg, [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "testsrc=size=1920x1080:rate=30",
      "-t", "0.4", "-c:v", "rawvideo", "-pix_fmt", "rgb24",
      "-f", "avi", alvo
    ]);

    const antes = fs.statSync(alvo).size;
    expect(antes).toBeGreaterThan(LIMITE_DE_VIDEO_BYTES);

    await expect(
      comprimirVideoSeNecessario({ path: alvo, mimetype: "video/mp4" })
    ).resolves.toBe(true);

    expect(fs.statSync(alvo).size).toBeLessThan(LIMITE_DE_VIDEO_BYTES);
  }, 120000);
});

describe("videoPrecisaConverter", () => {
  it.each([
    ["video/quicktime", "IMG_1652.MOV", true],
    ["video/x-matroska", "a.mkv", true],
    ["video/webm", "a.webm", true],
    ["video/x-msvideo", "a.avi", true],
    ["video/mp4", "a.mp4", false],
    ["video/3gpp", "a.3gp", false],
    // O navegador nem sempre declara o tipo: a extensão decide.
    ["", "IMG_1652.MOV", true],
    ["application/octet-stream", "clip.mov", true],
    ["", "foto.jpg", false],
    ["application/pdf", "doc.pdf", false],
    ["image/jpeg", "foto.jpg", false]
  ])("%s (%s) -> %s", (mimetype, originalname, esperado) => {
    expect(videoPrecisaConverter({ mimetype, originalname })).toBe(esperado);
  });
});

describe("converter vídeo que a Meta recusa (o .MOV do iPhone)", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const ffmpeg = () => require("@ffmpeg-installer/ffmpeg").path;

  const gerarMov = (nome: string): string => {
    const alvo = path.join(PASTA, nome);
    criados.push(alvo);
    fs.mkdirSync(PASTA, { recursive: true });
    execFileSync(ffmpeg(), [
      "-hide_banner", "-loglevel", "error", "-y",
      "-f", "lavfi", "-i", "testsrc=size=320x240:rate=15",
      "-t", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p",
      "-f", "mov", alvo
    ]);
    return alvo;
  };

  it("vira mp4 mesmo PEQUENO: o problema não é o tamanho", async () => {
    const alvo = gerarMov(`IMG_${Date.now()}.MOV`);
    expect(fs.statSync(alvo).size).toBeLessThan(LIMITE_DE_VIDEO_BYTES);

    const media: any = {
      path: alvo,
      filename: path.basename(alvo),
      originalname: "IMG_1652.MOV",
      mimetype: "video/quicktime"
    };

    await expect(comprimirVideoSeNecessario(media)).resolves.toBe(true);

    // O que o sender e a Meta vão ler.
    expect(media.mimetype).toBe("video/mp4");
    expect(media.originalname).toBe("IMG_1652.mp4");
    expect(path.extname(media.path)).toBe(".mp4");
    expect(media.filename).toBe(path.basename(media.path));
    criados.push(media.path);

    // O original some e o novo existe e DECODIFICA — o teste mede o arquivo.
    expect(fs.existsSync(alvo)).toBe(false);
    expect(fs.statSync(media.path).size).toBeGreaterThan(0);
    expect(() =>
      execFileSync(ffmpeg(), ["-v", "error", "-i", media.path, "-f", "null", "-"])
    ).not.toThrow();
  }, 120000);

  it("sem tipo declarado, a extensão .MOV também converte", async () => {
    const alvo = gerarMov(`SEM_TIPO_${Date.now()}.MOV`);
    const media: any = { path: alvo, originalname: "clip.MOV", mimetype: "" };

    await expect(comprimirVideoSeNecessario(media)).resolves.toBe(true);
    expect(media.mimetype).toBe("video/mp4");
    criados.push(media.path);
  }, 120000);

  it("passa por prepararMidiaParaEnvio e sai com nome-hash .mp4", async () => {
    const alvo = gerarMov(`PREP_${Date.now()}.MOV`);
    const media: any = {
      path: alvo,
      filename: path.basename(alvo),
      originalname: "IMG_9.MOV",
      mimetype: "video/quicktime"
    };

    await prepararMidiaParaEnvio(media);
    criados.push(media.path);

    expect(media.mimetype).toBe("video/mp4");
    expect(media.filename).toMatch(/^[0-9a-f]{32}\.mp4$/);
  }, 120000);

  it("arquivo que o ffmpeg não lê não lança: o original segue", async () => {
    const alvo = escrever(`QUEBRADO_${Date.now()}.MOV`, Buffer.from("isto nao e um video"));
    const media: any = { path: alvo, originalname: "x.MOV", mimetype: "video/quicktime" };

    await expect(comprimirVideoSeNecessario(media)).resolves.toBe(false);

    expect(fs.existsSync(alvo)).toBe(true);
    expect(media.path).toBe(alvo);
    expect(media.mimetype).toBe("video/quicktime");
    expect(fs.existsSync(`${alvo}.convertido.mp4`)).toBe(false);
  }, 60000);

  it("mp4 que já serve NÃO é recodificado", async () => {
    const alvo = escrever(`OK_${Date.now()}.mp4`, Buffer.alloc(2048));
    const media: any = { path: alvo, originalname: "ok.mp4", mimetype: "video/mp4" };

    await expect(comprimirVideoSeNecessario(media)).resolves.toBe(false);
    expect(fs.statSync(alvo).size).toBe(2048);
  });
});

describe("prepararMidiaParaEnvio", () => {
  it("comprime ANTES de deduplicar — o hash é do arquivo final", async () => {
    const media: any = {
      path: escrever(`ordem-${Date.now()}.mp4`, Buffer.from("video pequeno")),
      mimetype: "video/mp4"
    };

    await prepararMidiaParaEnvio(media);

    const esperado = crypto
      .createHash("sha256")
      .update("video pequeno")
      .digest("hex")
      .slice(0, 32);
    expect(path.basename(media.path)).toBe(`${esperado}.mp4`);
    criados.push(media.path);
  });
});
