/** Como a venda foi feita — ver a migration `20260924180000-add-sale-channel-to-tickets`. */
// "reuniao" entrou em 2026-09-25: venda fechada em call/reunião marcada não é
// "ligação" (o relatório de vendedores conta as duas separadas) nem "outro".
export const CANAIS_DA_VENDA = [
  "ligacao",
  "whatsapp",
  "reuniao",
  "presencial",
  "outro"
] as const;

export type CanalDaVenda = typeof CANAIS_DA_VENDA[number];

export const ehCanalDaVenda = (valor: unknown): valor is CanalDaVenda =>
  typeof valor === "string" && (CANAIS_DA_VENDA as readonly string[]).includes(valor);
