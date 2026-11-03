/*
 * O balão do histórico mostra o arquivo que o template levou no cabeçalho.
 *
 * Antes, todo template virava `mediaType: "conversation"`: a O.S. chegava ao
 * cliente com o PDF e o CRM mostrava "Segue em anexo a sua ordem de serviço"
 * sem anexo — e a equipe reenviava (Oficial TI, O.S. 0036, 30/10–01/11).
 */
const templateMediaFindOne = jest.fn();
const sendOfficialTemplate = jest.fn();
const createMessage = jest.fn();

jest.mock("../../../models/TemplateMedia", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => templateMediaFindOne(...a) }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn().mockResolvedValue({ id: 5, channel: "official" }) }
}));
jest.mock("../../WABAServices/whatsappOfficialApi", () => ({
  sendOfficialTemplate: (...a: any[]) => sendOfficialTemplate(...a)
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: (...a: any[]) => createMessage(...a)
}));
jest.mock("../BuscarCorpoDoTemplateService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));
jest.mock("../../WABAServices/DispatchOfficialIntegration", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../IaSolutionServices/SendTemplateMessageIaSolution", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));

import EnviarTemplatePeloCanal from "../EnviarTemplatePeloCanal";
import { midiaDoCabecalhoCadastrado } from "../../../helpers/midiaDoHistoricoDoTemplate";

const ticket = () => ({
  id: 99,
  companyId: 21,
  whatsappId: 5,
  whatsapp: { channel: "official" },
  contact: { number: "5511999998888" },
  update: jest.fn().mockResolvedValue(undefined)
});

const gravado = () => createMessage.mock.calls[0][0].messageData;

describe("EnviarTemplatePeloCanal — mídia no histórico", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sendOfficialTemplate.mockResolvedValue("wamid.1");
    templateMediaFindOne.mockResolvedValue(null);
  });

  it("a O.S. passa o PDF e o histórico grava o documento", async () => {
    await EnviarTemplatePeloCanal({
      ticket: ticket(),
      templateName: "ordem_de_servico",
      languageCode: "pt_BR",
      previewBody: "Olá Pedro! Segue em anexo a sua ordem de serviço nº 0036.",
      components: [
        {
          type: "header",
          parameters: [{ type: "document", document: { id: "M1", filename: "OS-0036-1.pdf" } }]
        }
      ],
      midiaDoHistorico: { mediaType: "document", fileName: "OS-0036-1.pdf" }
    });

    expect(gravado()).toEqual(
      expect.objectContaining({ mediaType: "document", mediaUrl: "OS-0036-1.pdf" })
    );
  });

  it("o cabeçalho cadastrado (campanha, funil) grava a imagem dele", async () => {
    templateMediaFindOne.mockResolvedValue({
      format: "IMAGE",
      mediaUrl: "https://api/public/promo.jpg",
      getDataValue: (k: string) => (k === "fileName" ? "promo.jpg" : undefined)
    });

    await EnviarTemplatePeloCanal({
      ticket: ticket(),
      templateName: "promo",
      languageCode: "pt_BR",
      previewBody: "Promoção!"
    });

    expect(gravado()).toEqual(
      expect.objectContaining({ mediaType: "image", mediaUrl: "promo.jpg" })
    );
  });

  it("template só de texto continua `conversation`, sem mediaUrl", async () => {
    await EnviarTemplatePeloCanal({
      ticket: ticket(),
      templateName: "lembrete",
      languageCode: "pt_BR",
      previewBody: "Oi!"
    });

    expect(gravado().mediaType).toBe("conversation");
    expect(gravado()).not.toHaveProperty("mediaUrl");
  });
});

describe("midiaDoCabecalhoCadastrado", () => {
  it.each([
    ["IMAGE", "image"],
    ["video", "video"],
    ["DOCUMENT", "document"]
  ])("%s → %s", (format, tipo) => {
    expect(midiaDoCabecalhoCadastrado(format, "a.bin")).toEqual({ mediaType: tipo, fileName: "a.bin" });
  });

  it("sem arquivo ou formato desconhecido não inventa mídia", () => {
    expect(midiaDoCabecalhoCadastrado("IMAGE", null)).toBeUndefined();
    expect(midiaDoCabecalhoCadastrado("LOCATION", "x")).toBeUndefined();
  });
});
