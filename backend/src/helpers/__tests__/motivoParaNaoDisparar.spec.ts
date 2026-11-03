import { motivoParaNaoDisparar } from "../canaisDaCampanha";

const whatsapp: any = { channel: "whatsapp", templateName: "x" };
const sms: any = { channel: "sms", message: "oi" };

describe("motivoParaNaoDisparar", () => {
  it("recusa campanha agendada sem canal nenhum (o caso da campanha 14)", () => {
    expect(
      motivoParaNaoDisparar({ canais: [], vaiDisparar: true, whatsappId: null })
    ).toMatch(/ao menos um canal/);
  });

  it("recusa WhatsApp sem conexão", () => {
    expect(
      motivoParaNaoDisparar({ canais: [whatsapp], vaiDisparar: true, whatsappId: null })
    ).toMatch(/conexão de WhatsApp/);
  });

  it("aceita WhatsApp com conexão e SMS sem conexão", () => {
    expect(motivoParaNaoDisparar({ canais: [whatsapp], vaiDisparar: true, whatsappId: 48 })).toBeNull();
    expect(motivoParaNaoDisparar({ canais: [sms], vaiDisparar: true, whatsappId: null })).toBeNull();
  });

  it("rascunho sem data pode ficar sem canal", () => {
    expect(motivoParaNaoDisparar({ canais: [], vaiDisparar: false, whatsappId: null })).toBeNull();
  });

  it("canais não enviados (edição parcial) não são conferidos", () => {
    expect(motivoParaNaoDisparar({ canais: undefined, vaiDisparar: true, whatsappId: null })).toBeNull();
  });
});
