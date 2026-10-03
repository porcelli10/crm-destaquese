import crypto from "crypto";

export type ResultadoDaAssinatura = "valida" | "invalida" | "sem-segredo";

/**
 * Confere o `X-Hub-Signature-256` que a Meta manda em todo POST do webhook:
 * HMAC-SHA256 do corpo CRU com o App Secret. Sem isso, qualquer um que saiba
 * um `phone_number_id` forja mensagem de lead.
 *
 * Recebe mais de um segredo porque WhatsApp e Instagram chegam na mesma
 * Callback URL e podem ser assinados por apps diferentes.
 */
const VerifyMetaSignature = (
  rawBody: Buffer | undefined,
  header: string | undefined,
  segredos: Array<string | undefined>
): ResultadoDaAssinatura => {
  const validos = segredos.filter(Boolean) as string[];
  if (validos.length === 0) return "sem-segredo";
  if (!rawBody || !header || !header.startsWith("sha256=")) return "invalida";

  const recebida = Buffer.from(header.slice("sha256=".length), "hex");

  const confere = validos.some(segredo => {
    const esperada = crypto
      .createHmac("sha256", segredo)
      .update(rawBody)
      .digest();
    return (
      esperada.length === recebida.length &&
      crypto.timingSafeEqual(esperada, recebida)
    );
  });

  return confere ? "valida" : "invalida";
};

export default VerifyMetaSignature;
