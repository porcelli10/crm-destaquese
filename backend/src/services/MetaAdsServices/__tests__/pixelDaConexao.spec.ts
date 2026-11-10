jest.mock("../../../models/Whatsapp", () => ({}));
jest.mock("../../../models/MetaConversionConfig", () => ({ findAll: jest.fn() }));
jest.mock("../metaConversionsApi", () => ({
  datasetDaWaba: jest.fn(),
  modoDeEnvio: (v: unknown) => (v === "crm" ? "crm" : "whatsapp")
}));
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn() } }));

import MetaConversionConfig from "../../../models/MetaConversionConfig";
import { datasetDaWaba } from "../metaConversionsApi";
import { filtrarPixelsDaConexao, pixelDaConexao } from "../pixelDaConexao";

const pixel = (id: number, datasetId: string, sendMode = "whatsapp") =>
  ({ id, datasetId, sendMode } as any);

// O caso real da Elite Games BH (empresa 36, 10/11/2026).
const DO_45 = pixel(7, "1186518063944686");
const DO_46 = pixel(22, "1129537083389093");

describe("pixelDaConexao", () => {
  beforeEach(() => jest.clearAllMocks());

  it("lead do número 46 vai ao pixel do 46, não ao primeiro", async () => {
    (MetaConversionConfig.findAll as jest.Mock).mockResolvedValue([DO_45, DO_46]);
    const whatsapp = { id: 46, officialWabaId: "4129651183942949", metaDatasetId: "1129537083389093" } as any;
    expect(await pixelDaConexao(36, whatsapp)).toBe(DO_46);
    expect(datasetDaWaba).not.toHaveBeenCalled();
  });

  it("sem cache, pergunta à Meta com o token da conexão e guarda", async () => {
    (MetaConversionConfig.findAll as jest.Mock).mockResolvedValue([DO_45, DO_46]);
    (datasetDaWaba as jest.Mock).mockResolvedValue("1186518063944686");
    const update = jest.fn();
    const whatsapp = { id: 45, officialWabaId: "1124316161346666", officialAccessToken: "tk", update } as any;
    expect(await pixelDaConexao(36, whatsapp)).toBe(DO_45);
    expect(datasetDaWaba).toHaveBeenCalledWith("1124316161346666", "tk");
    expect(update).toHaveBeenCalledWith({ metaDatasetId: "1186518063944686" });
  });

  it("um pixel só: não pergunta nada à Meta", async () => {
    (MetaConversionConfig.findAll as jest.Mock).mockResolvedValue([DO_45]);
    expect(await pixelDaConexao(36, { officialWabaId: "x", officialAccessToken: "t" } as any)).toBe(DO_45);
    expect(datasetDaWaba).not.toHaveBeenCalled();
  });

  it("dataset da WABA desconhecido: fica o primeiro, como antes", async () => {
    (MetaConversionConfig.findAll as jest.Mock).mockResolvedValue([DO_45, DO_46]);
    (datasetDaWaba as jest.Mock).mockResolvedValue(null);
    expect(await pixelDaConexao(36, { officialWabaId: "x", officialAccessToken: "t", update: jest.fn() } as any)).toBe(DO_45);
  });
});

describe("filtrarPixelsDaConexao", () => {
  it("o de modo CRM serve a qualquer número", () => {
    const crm = pixel(9, "999", "crm");
    expect(filtrarPixelsDaConexao([DO_45, crm, DO_46], "1129537083389093")).toEqual([crm, DO_46]);
  });
  it("nenhum serve: devolve a lista como veio", () => {
    expect(filtrarPixelsDaConexao([DO_45], "123")).toEqual([DO_45]);
  });
});
