import crypto from "crypto";
import VerifyMetaSignature from "../VerifyMetaSignature";

const corpo = Buffer.from(JSON.stringify({ object: "whatsapp_business_account" }));
const assinar = (segredo: string, buf: Buffer = corpo) =>
  `sha256=${crypto.createHmac("sha256", segredo).update(buf).digest("hex")}`;

describe("VerifyMetaSignature", () => {
  it("aceita a assinatura feita com o segredo do app", () => {
    expect(VerifyMetaSignature(corpo, assinar("abc"), ["abc"])).toBe("valida");
  });

  it("aceita quando qualquer um dos segredos confere (WhatsApp e Instagram)", () => {
    expect(VerifyMetaSignature(corpo, assinar("insta"), ["abc", "insta"])).toBe(
      "valida"
    );
  });

  it("recusa assinatura de outro segredo, corpo adulterado e header ausente", () => {
    expect(VerifyMetaSignature(corpo, assinar("outro"), ["abc"])).toBe("invalida");
    expect(
      VerifyMetaSignature(Buffer.from("{}"), assinar("abc"), ["abc"])
    ).toBe("invalida");
    expect(VerifyMetaSignature(corpo, undefined, ["abc"])).toBe("invalida");
    expect(VerifyMetaSignature(corpo, "sha256=zz", ["abc"])).toBe("invalida");
    expect(VerifyMetaSignature(undefined, assinar("abc"), ["abc"])).toBe(
      "invalida"
    );
  });

  it("sem segredo configurado não tem como conferir", () => {
    expect(VerifyMetaSignature(corpo, assinar("abc"), [undefined, ""])).toBe(
      "sem-segredo"
    );
  });
});
