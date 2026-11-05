import forge from "node-forge";

import { CertificadoInvalido, lerCertificadoA1 } from "../certificadoA1";

/** Gera um .pfx de verdade, no formato do e-CNPJ ("NOME:CNPJ" no CN). */
const gerarPfx = (senha: string, comChave = true): Buffer => {
  const chaves = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "01";
  cert.validity.notBefore = new Date("2026-01-01T00:00:00Z");
  cert.validity.notAfter = new Date("2027-01-01T00:00:00Z");
  const assunto = [{ name: "commonName", value: "LOJA TESTE LTDA:11222333000181" }];
  cert.setSubject(assunto);
  cert.setIssuer(assunto);
  cert.sign(chaves.privateKey);
  const p12 = forge.pkcs12.toPkcs12Asn1(
    comChave ? chaves.privateKey : (null as any),
    [cert],
    senha,
    { algorithm: "3des" }
  );
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary");
};

describe("lerCertificadoA1", () => {
  const pfx = gerarPfx("segredo");

  it("lê titular, CNPJ e validade", () => {
    const lido = lerCertificadoA1(pfx, "segredo");
    expect(lido.titular).toBe("LOJA TESTE LTDA");
    expect(lido.cnpj).toBe("11222333000181");
    expect(lido.validoAte.toISOString()).toBe("2027-01-01T00:00:00.000Z");
  });

  it("senha errada vira a frase, não uma exceção crua", () => {
    expect(() => lerCertificadoA1(pfx, "errada")).toThrow(CertificadoInvalido);
    expect(() => lerCertificadoA1(pfx, "errada")).toThrow(/senha/);
  });

  it("arquivo que não é certificado é recusado", () => {
    expect(() => lerCertificadoA1(Buffer.from("não sou pfx"), "x")).toThrow(
      /não é um certificado/
    );
  });

  it("certificado sem a chave privada é recusado", () => {
    expect(() => lerCertificadoA1(gerarPfx("s", false), "s")).toThrow(
      /chave privada/
    );
  });
});
