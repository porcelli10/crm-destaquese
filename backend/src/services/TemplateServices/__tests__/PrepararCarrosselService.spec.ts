/*
 * O envio de um carrossel acha a mídia de cada card — a da criação
 * (TemplateMedias, por cardIndex) ou a escolhida na biblioteca — e sobe à Meta.
 * O que estes testes travam: a estrutura vem do template APROVADO, a biblioteca
 * é escopada pela empresa e o tipo da mídia tem de bater com o aprovado.
 */
jest.mock("fs", () => ({
  __esModule: true,
  default: { existsSync: jest.fn(() => true), readFileSync: jest.fn(() => Buffer.from("x")) },
  existsSync: jest.fn(() => true),
  readFileSync: jest.fn(() => Buffer.from("x"))
}));
jest.mock("../../../config/upload", () => ({
  __esModule: true,
  default: { directory: "/app/public" }
}));
jest.mock("../../../models/MediaAsset", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/TemplateMedia", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  __esModule: true,
  uploadOfficialMedia: jest.fn()
}));
jest.mock("../BuscarCorpoDoTemplateService", () => ({
  __esModule: true,
  default: jest.fn(),
  buscarModeloDoTemplate: jest.fn()
}));

import MediaAsset from "../../../models/MediaAsset";
import TemplateMedia from "../../../models/TemplateMedia";
import { uploadOfficialMedia } from "../../WABAServices/whatsappOfficialApi";
import { buscarModeloDoTemplate } from "../BuscarCorpoDoTemplateService";
import PrepararCarrosselService from "../PrepararCarrosselService";

const card = (format: string) => ({
  components: [
    { type: "HEADER", format },
    { type: "BUTTONS", buttons: [{ type: "QUICK_REPLY", text: "Quero" }] }
  ]
});
const modelo = {
  name: "vitrine",
  components: [
    { type: "BODY", text: "Ofertas {{1}}" },
    { type: "CAROUSEL", cards: [card("IMAGE"), card("IMAGE")] }
  ]
};
const whatsapp: any = { id: 7, channel: "official" };
const linha = (fileName: string) => ({ getDataValue: () => fileName });

beforeEach(() => {
  jest.clearAllMocks();
  (buscarModeloDoTemplate as jest.Mock).mockResolvedValue(modelo);
  (TemplateMedia.findOne as jest.Mock).mockImplementation(async ({ where }: any) =>
    linha(`card${where.cardIndex}.jpg`)
  );
  let n = 0;
  (uploadOfficialMedia as jest.Mock).mockImplementation(async () => `meta${++n}`);
});

const preparar = (extra: any = {}) =>
  PrepararCarrosselService({
    whatsapp,
    companyId: 9,
    templateName: "vitrine",
    languageCode: "pt_BR",
    variaveisDoCorpo: { 1: "de hoje" },
    ...extra
  });

describe("PrepararCarrosselService", () => {
  it("usa a mídia guardada na criação, card a card", async () => {
    const r = await preparar();
    expect((TemplateMedia.findOne as jest.Mock).mock.calls.map(c => c[0].where.cardIndex)).toEqual([0, 1]);
    const carrossel = r.components.find((c: any) => c.type === "carousel");
    expect(carrossel.cards[1].components[0].parameters[0].image.id).toBe("meta2");
    expect(r.previewBody).toBe("Ofertas de hoje");
    expect(JSON.parse(r.dataJson).carrossel.map((c: any) => c.arquivo)).toEqual([
      "card0.jpg",
      "card1.jpg"
    ]);
  });

  it("troca pela mídia da biblioteca, procurada na empresa", async () => {
    (MediaAsset.findOne as jest.Mock).mockResolvedValue({
      mediaType: "image",
      mimetype: "image/png",
      name: "Promo",
      getDataValue: () => "promo.png"
    });
    const r = await preparar({ cards: [{ mediaAssetId: 55 }, {}] });
    expect(MediaAsset.findOne).toHaveBeenCalledWith({ where: { id: 55, companyId: 9 } });
    expect(JSON.parse(r.dataJson).carrossel[0].arquivo).toBe("promo.png");
    expect(TemplateMedia.findOne).toHaveBeenCalledTimes(1);
  });

  it("recusa vídeo num carrossel aprovado com imagem", async () => {
    (MediaAsset.findOne as jest.Mock).mockResolvedValue({
      mediaType: "video",
      getDataValue: () => "v.mp4"
    });
    const erro = await preparar({ cards: [{ mediaAssetId: 55 }] }).catch(e => e);
    expect(erro.message).toMatch(/card 1 precisa de uma imagem/);
    expect(uploadOfficialMedia).not.toHaveBeenCalled();
  });

  it("card sem mídia guardada pede para escolher na biblioteca", async () => {
    (TemplateMedia.findOne as jest.Mock).mockResolvedValue(null);
    const erro = await preparar().catch(e => e);
    expect(erro.message).toMatch(/card 1 não tem mídia guardada/);
  });

  it("só conexão oficial, e só template de carrossel", async () => {
    expect((await preparar({ whatsapp: { id: 7, channel: "iasolution" } }).catch(e => e)).message).toMatch(
      /conexão oficial/
    );
    (buscarModeloDoTemplate as jest.Mock).mockResolvedValue({
      components: [{ type: "BODY", text: "x" }]
    });
    expect((await preparar().catch(e => e)).message).toMatch(/não é um carrossel/);
  });
});
