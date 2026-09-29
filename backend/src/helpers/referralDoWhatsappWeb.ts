/**
 * O anúncio Click-to-WhatsApp, lido de uma mensagem do WhatsApp WEB (uazapi).
 *
 * Na Cloud API a Meta entrega o anúncio pronto em `messages[].referral`, e o
 * `SaveTicketReferralService` grava. No WhatsApp Web não existe `referral`: o
 * mesmo dado vem DENTRO da mensagem, em `contextInfo.externalAdReply` — o
 * cartão "Enviado de um anúncio" que o app desenha em cima da primeira
 * mensagem de quem clicou. Até 2026-09-29 o CRM não olhava, e todo lead de
 * anúncio de conexão uazapi entrava como "Orgânico".
 *
 * Três coisas que o formato obriga, e que estão codificadas aqui:
 *
 * 1. **O caminho varia.** O `contextInfo` fica dentro do tipo da mensagem
 *    (`extendedTextMessage`, `imageMessage`…) e o uazapi às vezes o põe em
 *    `content`, às vezes no topo. Em vez de listar caminhos (e perder o
 *    próximo), procura a chave `externalAdReply` em qualquer profundidade, com
 *    teto de profundidade e de nós — payload de terceiro não pode travar o
 *    webhook.
 * 2. **A caixa varia.** O whatsmeow serializa `sourceId` em umas versões e
 *    `SourceID`/`sourceID` em outras (a Evolution API teve exatamente esse
 *    bug: "externalAdReply não está chegando SourceID"). As chaves são lidas
 *    sem ligar para caixa nem sublinhado.
 * 3. **Sem id do anúncio, nada.** É a mesma régua do serviço que grava: sem
 *    `sourceId` não há o que cruzar com a campanha depois. Um cartão de link
 *    comum (preview de site) também usa `externalAdReply`, e é justamente o
 *    `sourceId` que o separa de um anúncio.
 *
 * Devolve no formato da Cloud API (`source_id`, `ctwa_clid`…), para o
 * `SaveTicketReferralService` gravar os dois canais pela mesma porta.
 */

const MAX_PROFUNDIDADE = 8;
const MAX_NOS = 500;

const chaveNormal = (k: string): string => k.replace(/_/g, "").toLowerCase();

/** Valor de `obj` pela chave, sem ligar para caixa nem `_`. */
const ler = (obj: any, ...nomes: string[]): string | null => {
  if (!obj || typeof obj !== "object") return null;
  const alvos = nomes.map(chaveNormal);
  for (const k of Object.keys(obj)) {
    if (!alvos.includes(chaveNormal(k))) continue;
    const v = obj[k];
    if (v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s) return s;
  }
  return null;
};

/** Primeiro objeto sob uma chave `externalAdReply`, em qualquer profundidade. */
export const acharExternalAdReply = (raiz: any): any | null => {
  const fila: { no: any; prof: number }[] = [{ no: raiz, prof: 0 }];
  let visitados = 0;
  while (fila.length) {
    const { no, prof } = fila.shift()!;
    if (!no || typeof no !== "object") continue;
    if (++visitados > MAX_NOS) return null;
    for (const k of Object.keys(no)) {
      const v = no[k];
      if (chaveNormal(k) === "externaladreply" && v && typeof v === "object") {
        return v;
      }
      if (v && typeof v === "object" && prof < MAX_PROFUNDIDADE) {
        fila.push({ no: v, prof: prof + 1 });
      }
    }
  }
  return null;
};

export interface ReferralCloudApi {
  source_id: string;
  source_type: string | null;
  source_url: string | null;
  headline: string | null;
  body: string | null;
  media_type: string | null;
  ctwa_clid: string | null;
}

/** O anúncio da mensagem, ou null quando ela não veio de anúncio. */
const referralDoWhatsappWeb = (mensagem: any): ReferralCloudApi | null => {
  const ad = acharExternalAdReply(mensagem);
  if (!ad) return null;

  const sourceId = ler(ad, "sourceId", "source_id");
  if (!sourceId) return null;

  // O whatsmeow manda `mediaType` como número do enum (1 imagem, 2 vídeo) em
  // algumas versões; a Cloud API manda "image"/"video". Guarda o que vier.
  const mediaBruto = ler(ad, "mediaType", "media_type");
  const media =
    mediaBruto === "1" ? "image" : mediaBruto === "2" ? "video" : mediaBruto;

  return {
    source_id: sourceId,
    // Cloud API: "ad" | "post". O WhatsApp Web às vezes manda em maiúsculas.
    source_type: ler(ad, "sourceType", "source_type")?.toLowerCase() || null,
    source_url: ler(ad, "sourceUrl", "source_url"),
    // O `title` do cartão é o `headline` da Cloud API; o `body` é o texto do
    // anúncio — é a 1ª linha dele que nomeia a campanha no relatório.
    headline: ler(ad, "title", "headline"),
    body: ler(ad, "body"),
    media_type: media,
    ctwa_clid: ler(ad, "ctwaClid", "ctwa_clid")
  };
};

export default referralDoWhatsappWeb;
