/**
 * Cartão de CONTATO que o agente de IA manda pelo `POST /api/messages/send`
 * (campo `contato: { nome, telefone }`).
 *
 * Pedido da Oficina do Smart (02/12): quando o cliente pede o telefone de uma
 * unidade, a loja quer que ele receba o CONTATO (toca e salva/chama), não um
 * número no meio do texto. Regra pura: quem fala com canal e banco é o
 * `SendContactCardService`.
 *
 * O corpo gravado na `Message` é o mesmo JSON da Cloud API que as mensagens de
 * contato RECEBIDAS já usam (`JSON.stringify(msg.contacts)`): o painel desenha o
 * card por essa forma (frontend/src/helpers/contatoCompartilhado.js), sem nada
 * novo do lado da tela.
 */

export interface CartaoDeContato {
  nome: string;
  /** só dígitos, com DDI (5531989575970) */
  telefone: string;
}

/**
 * Telefone do cartão: só dígitos, com o 55 na frente quando vier no formato
 * nacional (DDD + número, 10 ou 11 dígitos). Fora disso devolve "" — número
 * estranho não vira cartão (o envio cai no texto).
 */
export const telefoneDoCartao = (valor: unknown): string => {
  const d = String(valor ?? "").replace(/\D/g, "");
  if (d.length === 10 || d.length === 11) return `55${d}`;
  if (d.length >= 12 && d.length <= 15) return d;
  return "";
};

/**
 * Lê o `contato` do corpo do envio: objeto no JSON ou string JSON no multipart.
 * Sem nome ou sem telefone válido → null (o envio segue como texto comum).
 */
export const lerCartaoDeContato = (valor: unknown): CartaoDeContato | null => {
  let bruto: any = valor;
  if (typeof bruto === "string") {
    try {
      bruto = JSON.parse(bruto);
    } catch {
      return null;
    }
  }
  if (!bruto || typeof bruto !== "object") return null;
  const nome = String(bruto.nome ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
  const telefone = telefoneDoCartao(bruto.telefone);
  return nome && telefone ? { nome, telefone } : null;
};

/** O `contacts` da Cloud API (envio e corpo gravado na Message). */
export const contatosDaCloudApi = (c: CartaoDeContato) => [
  {
    name: { formatted_name: c.nome, first_name: c.nome },
    phones: [{ phone: `+${c.telefone}`, wa_id: c.telefone, type: "WORK" }]
  }
];

/** vCard do Baileys (o `waid` faz o WhatsApp mostrar "Conversar"). */
export const vcardDoCartao = (c: CartaoDeContato): string =>
  [
    "BEGIN:VCARD",
    "VERSION:3.0",
    `FN:${c.nome}`,
    `TEL;type=CELL;type=VOICE;waid=${c.telefone}:+${c.telefone}`,
    "END:VCARD"
  ].join("\n");

/** Texto para o canal que não manda cartão (Instagram, Messenger, Hub…). */
export const textoDoCartao = (c: CartaoDeContato): string => `${c.nome}: +${c.telefone}`;
