/**
 * De onde o lead veio, quando NINGUÉM consegue provar sozinho.
 *
 * O CRM já sabe a origem em três casos, e neles não se escolhe nada: o
 * referral da Meta (o lead clicou no anúncio), a regra de origem da landing
 * page (`TicketOrigins`) e a CONEXÃO por onde a conversa entrou — Instagram
 * Direct é Instagram, e não há dúvida possível.
 *
 * Sobra o caso que não tem prova nenhuma: o card criado pela API, sem uma
 * única mensagem. Ele herda a conexão do TOKEN que fez a chamada, então uma
 * lista importada com o token do perfil do Instagram vira 253 cards "Canal:
 * Instagram" sem nenhuma conversa de Instagram (empresa 1, medido em
 * 25/09/2026). O campo não estava errado: ele responde "por onde entrou", e a
 * pergunta de quem olha o card é "de onde veio".
 *
 * Por isso a origem manual é uma coluna à parte, e não uma correção do canal:
 * canal é fato do sistema, origem é o que a pessoa sabe. Preenchida, ela
 * vence a inferência na tela; vazia, a tela mostra o que conseguiu inferir.
 *
 * STRING e não ENUM do Postgres, pela mesma razão do `saleChannel`:
 * acrescentar valor a enum exige ALTER TYPE, e o entrypoint engole erro de
 * migration.
 */
export const ORIGENS_DO_LEAD = [
  "instagram",
  "facebook",
  "whatsapp",
  "indicacao",
  "prospeccao",
  "google",
  "site",
  // Viu a loja da rua e entrou (ou mandou mensagem): o lead de balcão.
  "fachada",
  "outro"
] as const;

export type OrigemDoLead = typeof ORIGENS_DO_LEAD[number];

export const ehOrigemDoLead = (valor: unknown): valor is OrigemDoLead =>
  typeof valor === "string" &&
  (ORIGENS_DO_LEAD as readonly string[]).includes(valor);

/**
 * O nome do contato, como ele deve ser gravado — ou o motivo de não gravar.
 *
 * Mora aqui, e não dentro do controller, porque o controller do ticket arrasta
 * o socket e o baileys no import: a regra ficaria sem teste possível, e é ela
 * que decide o que entra no banco.
 */
export const nomeDoContatoParaGravar = (
  valor: unknown
): { nome: string | null; motivo: string | null } => {
  const limpo = String(valor ?? "").trim();
  if (!limpo) return { nome: null, motivo: "Informe o nome." };
  // 120 é o limite que a tela também aplica; acima disso o banco truncaria em
  // silêncio e o card mostraria um nome pela metade.
  if (limpo.length > 120) return { nome: null, motivo: "Nome muito longo." };
  return { nome: limpo, motivo: null };
};
