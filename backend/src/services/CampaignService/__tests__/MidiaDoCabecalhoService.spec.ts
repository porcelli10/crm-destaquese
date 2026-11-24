/*
 * A midia do cabecalho do template de uma campanha: subir a Meta UMA vez e
 * reaproveitar o id. O que se protege e o custo (dez mil contatos nao sao dez
 * mil uploads) e o isolamento entre empresas.
 */
const findOneAsset = jest.fn();
jest.mock("../../../models/MediaAsset", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => findOneAsset(...a) }
}));
jest.mock("../../../models/CampaignChannel", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../config/upload", () => ({
  __esModule: true,
  default: { directory: "/tmp/midia-teste" }
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

const upload = jest.fn();
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  uploadOfficialMedia: (...a: any[]) => upload(...a)
}));

import fs from "fs";
import {
  cacheDaMidiaValido,
  obterMidiaDoCabecalho
} from "../MidiaDoCabecalhoService";

const DIA = 24 * 60 * 60 * 1000;

describe("cacheDaMidiaValido", () => {
  const agora = new Date("2026-10-10T12:00:00Z").getTime();

  it("vale ate 20 dias — a Meta guarda 30, e nunca se usa id no limite", () => {
    expect(cacheDaMidiaValido("M1", new Date(agora - 19 * DIA), agora)).toBe(true);
    expect(cacheDaMidiaValido("M1", new Date(agora - 21 * DIA), agora)).toBe(false);
  });

  it("sem id ou sem data nao vale", () => {
    expect(cacheDaMidiaValido(null, new Date(agora), agora)).toBe(false);
    expect(cacheDaMidiaValido("M1", null, agora)).toBe(false);
    expect(cacheDaMidiaValido("M1", "lixo", agora)).toBe(false);
  });

  it("data no futuro nao vale (relogio errado nao pode eternizar o cache)", () => {
    expect(cacheDaMidiaValido("M1", new Date(agora + DIA), agora)).toBe(false);
  });
});

describe("obterMidiaDoCabecalho", () => {
  const asset = (extra: any = {}) => ({
    mediaType: "image",
    mimetype: "image/jpeg",
    name: "promo.jpg",
    getDataValue: () => "abc123.jpg",
    ...extra
  });

  const canal = (extra: any = {}): any => ({
    id: 1,
    campaignId: 3,
    headerMediaId: 8,
    headerMetaMediaId: null,
    headerMetaMediaAt: null,
    update: jest.fn(async function (this: any, dados: any) {
      Object.assign(this, dados);
    }),
    ...extra
  });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(fs, "existsSync").mockReturnValue(true);
    jest.spyOn(fs, "readFileSync").mockReturnValue(Buffer.from("arquivo"));
  });

  afterEach(() => jest.restoreAllMocks());

  it("canal sem midia nao faz nada", async () => {
    expect(
      await obterMidiaDoCabecalho(canal({ headerMediaId: null }), {} as any, 9)
    ).toBeNull();
    expect(findOneAsset).not.toHaveBeenCalled();
  });

  it("sobe a Meta, guarda o id e devolve o cabecalho", async () => {
    findOneAsset.mockResolvedValue(asset());
    upload.mockResolvedValue("META-1");
    const c = canal();

    const r = await obterMidiaDoCabecalho(c, { id: 2 } as any, 9);

    expect(r).toEqual({ tipo: "image", mediaId: "META-1", filename: "promo.jpg", arquivo: "abc123.jpg" });
    expect(upload).toHaveBeenCalledTimes(1);
    expect(c.update).toHaveBeenCalledWith(
      expect.objectContaining({ headerMetaMediaId: "META-1" })
    );
    expect(upload.mock.calls[0][0].mimetype).toBe("image/jpeg");
  });

  it("a midia e procurada na EMPRESA", async () => {
    findOneAsset.mockResolvedValue(asset());
    upload.mockResolvedValue("META-1");

    await obterMidiaDoCabecalho(canal(), {} as any, 9);

    expect(findOneAsset.mock.calls[0][0].where).toEqual({ id: 8, companyId: 9 });
  });

  it("id em cache valido NAO sobe de novo", async () => {
    findOneAsset.mockResolvedValue(asset({ mediaType: "video" }));
    const c = canal({ headerMetaMediaId: "JA-TEM", headerMetaMediaAt: new Date() });

    const r = await obterMidiaDoCabecalho(c, {} as any, 9);

    expect(r?.mediaId).toBe("JA-TEM");
    expect(r?.tipo).toBe("video");
    expect(upload).not.toHaveBeenCalled();
  });

  it("cache vencido sobe de novo", async () => {
    findOneAsset.mockResolvedValue(asset());
    upload.mockResolvedValue("META-2");
    const c = canal({
      headerMetaMediaId: "VELHO",
      headerMetaMediaAt: new Date(Date.now() - 25 * DIA)
    });

    expect((await obterMidiaDoCabecalho(c, {} as any, 9))?.mediaId).toBe("META-2");
  });

  it("disparos paralelos do mesmo canal fazem UM upload so", async () => {
    findOneAsset.mockResolvedValue(asset());
    let liberar: (v: string) => void = () => undefined;
    upload.mockReturnValue(new Promise<string>(res => (liberar = res)));
    const c = canal();

    const todos = Promise.all([
      obterMidiaDoCabecalho(c, {} as any, 9),
      obterMidiaDoCabecalho(c, {} as any, 9),
      obterMidiaDoCabecalho(c, {} as any, 9)
    ]);
    // da a vez para os tres chegarem ao ponto de espera
    await new Promise(r => setTimeout(r, 20));
    liberar("META-3");
    const rs = await todos;

    expect(upload).toHaveBeenCalledTimes(1);
    expect(rs.map(r => r?.mediaId)).toEqual(["META-3", "META-3", "META-3"]);
  });

  it("midia apagada da biblioteca da erro legivel", async () => {
    findOneAsset.mockResolvedValue(null);

    await expect(obterMidiaDoCabecalho(canal(), {} as any, 9)).rejects.toThrow(
      /não foi encontrada na biblioteca/
    );
  });

  it("arquivo que sumiu do servidor da erro legivel", async () => {
    findOneAsset.mockResolvedValue(asset());
    (fs.existsSync as jest.Mock).mockReturnValue(false);

    await expect(obterMidiaDoCabecalho(canal(), {} as any, 9)).rejects.toThrow(
      /não está mais no servidor/
    );
  });
});
