import { diagnosticarConversao } from "../metaAdsApi";

describe("diagnosticarConversao — o token consegue devolver a venda?", () => {
  it("com as duas permissões de WhatsApp, está pronto", () => {
    expect(
      diagnosticarConversao([
        "ads_read",
        "business_management",
        "whatsapp_business_management",
        "whatsapp_business_manage_events"
      ])
    ).toEqual({ ready: true, missing: [], known: true });
  });

  it("aponta exatamente o que falta (o caso real de hoje)", () => {
    const d = diagnosticarConversao([
      "business_management",
      "whatsapp_business_management",
      "whatsapp_business_messaging",
      "public_profile"
    ]);

    expect(d.ready).toBe(false);
    expect(d.known).toBe(true);
    expect(d.missing).toEqual(["whatsapp_business_manage_events"]);
  });

  it("sem lista de escopos não promete que está pronto", () => {
    for (const entrada of [null, undefined, []]) {
      const d = diagnosticarConversao(entrada as any);
      expect(d.ready).toBe(false);
      expect(d.known).toBe(false);
    }
  });
});
