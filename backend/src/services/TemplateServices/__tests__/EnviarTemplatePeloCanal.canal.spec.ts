/*
 * Canal que não envia template (Instagram, Facebook, WhatsApp não oficial) caía
 * no envio oficial sem número: o endereço virava `//messages` e o erro saía como
 * ECONNREFUSED ::1:80 (CB iPhones, conexão 124, 06/11). Agora o erro diz o motivo.
 */
const enviarOficial = jest.fn();
const enviarHub = jest.fn();

jest.mock("../../WABAServices/SendTemplateMessageOfficial", () => ({
  __esModule: true,
  default: (...a: any[]) => enviarOficial(...a)
}));
jest.mock("../../IaSolutionServices/SendTemplateMessageIaSolution", () => ({
  __esModule: true,
  default: (...a: any[]) => enviarHub(...a)
}));
jest.mock("../../../models/TemplateMedia", () => ({
  __esModule: true,
  default: { findOne: jest.fn().mockResolvedValue(null) }
}));

import EnviarTemplatePeloCanal from "../EnviarTemplatePeloCanal";

const envio = (channel?: string): any => ({
  ticket: { id: 1, whatsappId: 124, whatsapp: channel ? { channel } : undefined },
  templateName: "orcamento_followup_1",
  languageCode: "pt_BR"
});

beforeEach(() => {
  enviarOficial.mockReset().mockResolvedValue("wamid.1");
  enviarHub.mockReset().mockResolvedValue(undefined);
});

describe("EnviarTemplatePeloCanal — canal sem template", () => {
  it.each(["instagram", "facebook", "uazapi"])("%s: recusa com ERR_CANAL_SEM_TEMPLATE, sem chamar a Meta", async canal => {
    await expect(EnviarTemplatePeloCanal(envio(canal))).rejects.toMatchObject({
      message: "ERR_CANAL_SEM_TEMPLATE"
    });
    expect(enviarOficial).not.toHaveBeenCalled();
  });

  it("oficial segue para a Meta", async () => {
    await EnviarTemplatePeloCanal(envio("official"));
    expect(enviarOficial).toHaveBeenCalled();
  });

  it("iasolution segue para o Hub", async () => {
    await EnviarTemplatePeloCanal(envio("iasolution"));
    expect(enviarHub).toHaveBeenCalled();
  });

  it("canal desconhecido (whatsapp não carregado) segue como antes", async () => {
    await EnviarTemplatePeloCanal(envio());
    expect(enviarOficial).toHaveBeenCalled();
  });
});
