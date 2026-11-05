import forge from "node-forge";
import { SignedXml } from "xml-crypto";
import { DOMParser } from "@xmldom/xmldom";
import xpath from "xpath";

import { montarDps } from "../../../helpers/dpsNacional";
import { abrirChaveECertificado } from "../certificadoA1";
import { assinarDps } from "../assinarDps";
import { classificarEnvio, lerErros } from "../sefinNacional";

const gerarPfx = (): Buffer => {
  const chaves = forge.pki.rsa.generateKeyPair(1024);
  const cert = forge.pki.createCertificate();
  cert.publicKey = chaves.publicKey;
  cert.serialNumber = "02";
  cert.validity.notBefore = new Date("2026-01-01T00:00:00Z");
  cert.validity.notAfter = new Date("2027-01-01T00:00:00Z");
  const assunto = [{ name: "commonName", value: "LOJA:11222333000181" }];
  cert.setSubject(assunto);
  cert.setIssuer(assunto);
  cert.sign(chaves.privateKey);
  const p12 = forge.pkcs12.toPkcs12Asn1(chaves.privateKey, [cert], "s", { algorithm: "3des" });
  return Buffer.from(forge.asn1.toDer(p12).getBytes(), "binary");
};

describe("assinarDps", () => {
  it("a assinatura é válida e cobre o infDPS", () => {
    const cred = abrirChaveECertificado(gerarPfx(), "s");
    const { xml } = montarDps({
      ambiente: "homologacao",
      emitidaEm: new Date(),
      serie: "1",
      numero: 1,
      prestador: {
        cnpj: "11222333000181",
        codigoMunicipio: "1302603",
        simplesNacional: 1,
        regimeEspecial: 0
      },
      tomador: { nome: "Cliente" },
      servico: { codigoTributacaoNacional: "140101", descricao: "Conserto", valor: 100 }
    });
    const assinado = assinarDps(xml, cred.chavePem, cred.certificadoBase64);

    expect(assinado).toContain("<Signature");
    expect(assinado).toContain(cred.certificadoBase64);

    const doc = new DOMParser().parseFromString(assinado);
    const assinatura = xpath.select(
      "//*[local-name(.)='Signature' and namespace-uri(.)='http://www.w3.org/2000/09/xmldsig#']",
      doc
    )[0] as any;
    const verif = new SignedXml();
    (verif as any).keyInfoProvider = { getKey: () => Buffer.from(cred.certificadoPem) };
    verif.loadSignature(assinatura);
    expect(verif.checkSignature(assinado)).toBe(true);

    // Mexer em um byte do conteúdo assinado invalida a assinatura.
    const adulterado = assinado.replace("<vServ>100.00</vServ>", "<vServ>1.00</vServ>");
    const verif2 = new SignedXml();
    (verif2 as any).keyInfoProvider = { getKey: () => Buffer.from(cred.certificadoPem) };
    verif2.loadSignature(assinatura);
    expect(verif2.checkSignature(adulterado)).toBe(false);
  });
});

describe("classificarEnvio", () => {
  it("201 com chave é autorizada", () => {
    const r = classificarEnvio(201, { chaveAcesso: "1302603...", alertas: [] });
    expect(r.tipo).toBe("autorizada");
  });
  it("400 com erros é rejeitada, com o motivo do portal", () => {
    const r: any = classificarEnvio(400, {
      erros: [{ Codigo: "E0001", Descricao: "CNPJ do prestador não habilitado" }]
    });
    expect(r.tipo).toBe("rejeitada");
    expect(r.motivo).toBe("[E0001] CNPJ do prestador não habilitado");
  });
  it("5xx e DPS já existente são INCERTOS, nunca rejeição", () => {
    expect(classificarEnvio(503, {}).tipo).toBe("incerto");
    expect(
      classificarEnvio(400, { erros: [{ descricao: "DPS já existe para este Id" }] }).tipo
    ).toBe("incerto");
  });
  it("201 sem chave é incerto", () => {
    expect(classificarEnvio(201, {}).tipo).toBe("incerto");
  });
  it("lerErros aceita mensagem solta", () => {
    expect(lerErros({ mensagem: "fora do ar" }).motivo).toBe("fora do ar");
  });
});
