import forge from "node-forge";

/*
 * Lê um certificado A1 (.pfx / .p12) com a senha. JavaScript puro
 * (node-forge): a imagem node:20-alpine não precisa de openssl nem de nada
 * nativo.
 *
 * Abrir aqui, no envio, é o que transforma "senha errada" e "arquivo que não
 * é certificado" num aviso na hora — e não numa nota recusada semanas depois.
 */

export interface CertificadoLido {
  titular: string | null;
  cnpj: string | null;
  validoDe: Date;
  validoAte: Date;
}

export class CertificadoInvalido extends Error {}

/**
 * O CNPJ do titular num e-CNPJ ICP-Brasil: no CN ("NOME DA EMPRESA:12345678000190")
 * ou, na falta, a primeira sequência de 14 dígitos do assunto.
 */
const cnpjDoAssunto = (cn: string | null, assunto: string): string | null => {
  const dosDoisPontos = cn?.match(/:(\d{14})\s*$/);
  if (dosDoisPontos) return dosDoisPontos[1];
  const qualquer = assunto.match(/\d{14}/);
  return qualquer ? qualquer[0] : null;
};

export const lerCertificadoA1 = (
  pfx: Buffer,
  senha: string
): CertificadoLido => {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha);
  } catch (err: any) {
    const msg = String(err?.message || "");
    if (/password|mac|invalid/i.test(msg)) {
      throw new CertificadoInvalido(
        "A senha não abre este certificado. Confira a senha com quem emitiu o certificado."
      );
    }
    throw new CertificadoInvalido(
      "O arquivo não é um certificado A1 válido (.pfx ou .p12)."
    );
  }

  const chaves = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] ||
      [])
  ];
  if (!chaves.length) {
    throw new CertificadoInvalido(
      "O arquivo não traz a chave privada. Exporte o certificado A1 COM a chave privada."
    );
  }

  const certs = (
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []
  )
    .map(b => b.cert)
    .filter(Boolean) as forge.pki.Certificate[];

  // O do titular é o que não é autoridade certificadora (a cadeia vem junto).
  const cert =
    certs.find(c => {
      const bc: any = c.getExtension("basicConstraints");
      return !bc || !bc.cA;
    }) || certs[0];

  if (!cert) {
    throw new CertificadoInvalido("O arquivo não traz o certificado do titular.");
  }

  const cnAttr = cert.subject.getField("CN");
  const cn = cnAttr ? String(cnAttr.value) : null;
  const assunto = cert.subject.attributes.map(a => String(a.value)).join(" ");

  return {
    titular: cn ? cn.replace(/:\d{11,14}\s*$/, "").trim() : null,
    cnpj: cnpjDoAssunto(cn, assunto),
    validoDe: cert.validity.notBefore,
    validoAte: cert.validity.notAfter
  };
};

/**
 * A chave privada e o certificado do titular em PEM, para assinar a DPS e
 * para a conexão com o portal (que também se identifica pelo certificado).
 *
 * Só existe em memória, durante a emissão: nunca é gravado assim.
 */
export const abrirChaveECertificado = (
  pfx: Buffer,
  senha: string
): { chavePem: string; certificadoPem: string; certificadoBase64: string } => {
  lerCertificadoA1(pfx, senha); // mesmas conferências e mensagens

  const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
  const p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, senha);

  const bagChave =
    (p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || [])[0] ||
    (p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || [])[0];
  const chave = bagChave?.key as forge.pki.rsa.PrivateKey | undefined;
  if (!chave) throw new CertificadoInvalido("O certificado não traz a chave privada.");

  const certs = (
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []
  )
    .map(b => b.cert)
    .filter(Boolean) as forge.pki.Certificate[];

  // O certificado cuja chave pública casa com a chave privada é o do titular.
  const doTitular =
    certs.find(c => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return pub?.n && pub.n.equals((chave as any).n);
    }) || certs[0];

  const certificadoPem = forge.pki.certificateToPem(doTitular);
  const certificadoBase64 = forge.util.encode64(
    forge.asn1.toDer(forge.pki.certificateToAsn1(doTitular)).getBytes()
  );

  return {
    chavePem: forge.pki.privateKeyToPem(chave),
    certificadoPem,
    certificadoBase64
  };
};
