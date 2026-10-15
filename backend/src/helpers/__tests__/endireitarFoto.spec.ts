import { execFileSync } from "child_process";
import fs from "fs";
import os from "os";
import path from "path";

import {
  endireitarFotoSeNecessario,
  orientacaoDoJpeg
} from "../prepararMidiaParaEnvio";

jest.mock("../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

// eslint-disable-next-line @typescript-eslint/no-var-requires
const ffmpeg = require("@ffmpeg-installer/ffmpeg").path;

/** APP1 com um IFD de uma entrada só: a orientação. */
const app1ComOrientacao = (valor: number, le = false): Buffer => {
  const tiff = Buffer.alloc(8 + 2 + 12 + 4);
  tiff.write(le ? "II" : "MM", 0, "latin1");
  const u16 = (v: number, o: number) => (le ? tiff.writeUInt16LE(v, o) : tiff.writeUInt16BE(v, o));
  const u32 = (v: number, o: number) => (le ? tiff.writeUInt32LE(v, o) : tiff.writeUInt32BE(v, o));
  u16(42, 2);
  u32(8, 4);
  u16(1, 8);
  u16(0x0112, 10);
  u16(3, 12);
  u32(1, 14);
  u16(valor, 18);
  const corpo = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), tiff]);
  const cab = Buffer.from([0xff, 0xe1, 0, 0]);
  cab.writeUInt16BE(corpo.length + 2, 2);
  return Buffer.concat([cab, corpo]);
};

const dimensoes = (arquivo: string): [number, number] => {
  const d = fs.readFileSync(arquivo);
  let pos = 2;
  while (pos < d.length) {
    const m = d[pos + 1];
    if (m >= 0xc0 && m <= 0xc2) return [d.readUInt16BE(pos + 7), d.readUInt16BE(pos + 5)];
    pos += 2 + d.readUInt16BE(pos + 2);
  }
  throw new Error("sem SOF");
};

describe("endireitar a foto pela orientação EXIF", () => {
  let pasta: string;
  let deitada: Buffer;

  beforeAll(() => {
    pasta = fs.mkdtempSync(path.join(os.tmpdir(), "foto-"));
    const base = path.join(pasta, "base.jpg");
    // 64x32: deitada, como o celular grava a foto em pé.
    execFileSync(ffmpeg, ["-loglevel", "error", "-y", "-f", "lavfi", "-i", "color=c=red:s=64x32", "-frames:v", "1", base]);
    deitada = fs.readFileSync(base);
  });

  afterAll(() => fs.rmSync(pasta, { recursive: true, force: true }));

  const comOrientacao = (valor: number, le = false) =>
    Buffer.concat([deitada.subarray(0, 2), app1ComOrientacao(valor, le), deitada.subarray(2)]);

  it("lê a orientação nas duas ordens de bytes", () => {
    expect(orientacaoDoJpeg(comOrientacao(6))).toBe(6);
    expect(orientacaoDoJpeg(comOrientacao(8, true))).toBe(8);
  });

  it("sem marcação, ou fora de JPEG, é 1", () => {
    expect(orientacaoDoJpeg(deitada)).toBe(1);
    expect(orientacaoDoJpeg(Buffer.from("PNG qualquer"))).toBe(1);
  });

  it("orientação 6 vira pixels em pé, sem a marcação", async () => {
    const arquivo = path.join(pasta, "seis.jpg");
    fs.writeFileSync(arquivo, comOrientacao(6));
    const media = { path: arquivo, mimetype: "image/jpeg", originalname: "seis.jpg" };

    expect(await endireitarFotoSeNecessario(media)).toBe(true);
    expect(dimensoes(arquivo)).toEqual([32, 64]);
    expect(orientacaoDoJpeg(fs.readFileSync(arquivo))).toBe(1);
  });

  it("foto já em pé não é tocada", async () => {
    const arquivo = path.join(pasta, "um.jpg");
    fs.writeFileSync(arquivo, comOrientacao(1));
    const antes = fs.readFileSync(arquivo);

    expect(await endireitarFotoSeNecessario({ path: arquivo, mimetype: "image/jpeg" })).toBe(false);
    expect(fs.readFileSync(arquivo).equals(antes)).toBe(true);
  });

  it("não mexe em PNG nem em vídeo", async () => {
    const arquivo = path.join(pasta, "x.png");
    fs.writeFileSync(arquivo, comOrientacao(6));
    expect(await endireitarFotoSeNecessario({ path: arquivo, mimetype: "image/png" })).toBe(false);
  });
});
