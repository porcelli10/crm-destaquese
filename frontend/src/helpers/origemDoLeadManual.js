/**
 * De onde o lead veio — o que a tela mostra no card, e quando dá para dizer
 * isso sozinho.
 *
 * ## A regra: prova primeiro, palpite depois, pessoa por último
 *
 * 1. **Dito à mão** (`ticket.leadSource`) vence tudo. É alguém corrigindo o
 *    que o sistema não tinha como saber, e um automatismo que sobrescrevesse
 *    isso apagaria trabalho humano a cada F5.
 * 2. **Referral da Meta**: o lead clicou num anúncio ou publicação. O
 *    `sourceUrl` diz de qual rede — é o único campo que distingue, porque o
 *    `sourceType` só separa "ad" de "post".
 * 3. **Regra da landing page** (`TicketOrigins.plataforma`): a frase que o
 *    site planta no link do WhatsApp.
 * 4. **A conexão da conversa**, e só quando houve conversa: quem falou pelo
 *    Instagram Direct veio do Instagram, sem dúvida possível.
 * 5. **Não identificado**: card criado pela API, sem uma única mensagem. Ele
 *    herda a conexão do TOKEN de quem o criou — foi o que fez 253 cards da
 *    empresa 1 aparecerem como "Instagram" sem nenhuma conversa de Instagram.
 *    Aqui a tela PERGUNTA em vez de afirmar, e a resposta vira o caso 1.
 */

export const ORIGENS_DO_LEAD = [
  { value: "instagram", label: "Instagram" },
  { value: "facebook", label: "Facebook" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "indicacao", label: "Indicação" },
  { value: "prospeccao", label: "Prospecção / lista" },
  { value: "google", label: "Google" },
  { value: "site", label: "Site" },
  { value: "fachada", label: "Fachada" },
  { value: "outro", label: "Outro" },
];

export const rotuloDaOrigemDoLead = (valor) =>
  ORIGENS_DO_LEAD.find((o) => o.value === valor)?.label || null;

/** A conexão por onde a conversa entrou é prova de Instagram? */
const conexaoEhInstagram = (ticket) =>
  String(ticket?.whatsapp?.channel || "").toLowerCase() === "instagram";

/**
 * O que a tela deduz, sem nada dito à mão. Devolve
 * `{ origem, comoSoube }` — `origem` nulo quando não dá para afirmar.
 */
export const origemInferida = (ticket, conversion) => {
  // `GET /kanban/tickets/:id/conversion` devolve os campos do referral no topo
  // (`fromAd`, `sourceUrl`, `sourceType`…), não aninhados.
  if (conversion?.fromAd) {
    const url = String(conversion.sourceUrl || "").toLowerCase();
    const rede = url.includes("instagram")
      ? "instagram"
      : url.includes("facebook") || url.includes("fb.")
      ? "facebook"
      : conexaoEhInstagram(ticket)
      ? "instagram"
      : "facebook";
    return { origem: rede, comoSoube: "clicou no anúncio" };
  }

  if (conversion?.origem?.plataforma) {
    return {
      origem: null,
      comoSoube: `regra da landing page: ${conversion.origem.plataforma}`,
    };
  }

  // Sem mensagem nenhuma não houve conversa: a conexão do card é a de quem o
  // criou pela API, não a de por onde o lead falou. Não afirma nada.
  if (!ticket?.lastMessage) return { origem: null, comoSoube: null };

  if (conexaoEhInstagram(ticket)) {
    return { origem: "instagram", comoSoube: "conversou pelo Instagram" };
  }
  return { origem: "whatsapp", comoSoube: "conversou pelo WhatsApp" };
};
