import { SignedXml } from "xml-crypto";

/*
 * Assinatura XMLDSig da DPS: envelopada, sobre o `infDPS` (pelo atributo Id),
 * com C14N e o certificado do titular no KeyInfo — o mesmo desenho da NF-e.
 *
 * CONFERIR no primeiro envio: o algoritmo. O manual da NFS-e nacional segue a
 * família da NF-e (RSA-SHA1); se o portal recusar a assinatura pelo
 * algoritmo, trocar as duas constantes abaixo por SHA-256.
 */
export const ALGORITMO_ASSINATURA = "http://www.w3.org/2000/09/xmldsig#rsa-sha1";
export const ALGORITMO_DIGEST = "http://www.w3.org/2000/09/xmldsig#sha1";
const C14N = "http://www.w3.org/TR/2001/REC-xml-c14n-20010315";
const ENVELOPADA = "http://www.w3.org/2000/09/xmldsig#enveloped-signature";

/**
 * Assina o elemento `elemento` (pelo Id) do XML. Serve à DPS (`infDPS`) e ao
 * pedido de evento (`infPedReg`): a mesma assinatura nos dois, para um ajuste
 * de algoritmo valer de uma vez para emitir e cancelar.
 */
export const assinarXml = (
  xml: string,
  elemento: string,
  chavePem: string,
  certificadoBase64: string
): string => {
  const caminho = `//*[local-name(.)='${elemento}']`;
  const sig = new SignedXml();
  sig.addReference(caminho, [ENVELOPADA, C14N], ALGORITMO_DIGEST);
  sig.signingKey = chavePem;
  sig.signatureAlgorithm = ALGORITMO_ASSINATURA;
  sig.canonicalizationAlgorithm = C14N;
  (sig as any).keyInfoProvider = {
    getKeyInfo: () =>
      `<X509Data><X509Certificate>${certificadoBase64}</X509Certificate></X509Data>`
  };
  sig.computeSignature(xml, {
    location: { reference: caminho, action: "after" }
  });
  return sig.getSignedXml();
};

export const assinarDps = (
  xml: string,
  chavePem: string,
  certificadoBase64: string
): string => assinarXml(xml, "infDPS", chavePem, certificadoBase64);
