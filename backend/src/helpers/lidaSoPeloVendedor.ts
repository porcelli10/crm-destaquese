import Setting from "../models/Setting";

/**
 * "Só marcar como lida quando o vendedor responder" (2026-11-25), por empresa.
 *
 * Ligada, ABRIR a conversa não zera mais o contador de não lidas, nem aceitar
 * ou transferir: o atendimento só sai de não lido quando uma PESSOA responde
 * (pelo painel ou pelo celular) ou alguém aperta "Marcar como lida". Resposta
 * do agente de IA nunca zera — isso vale com ou sem a chave (ver
 * `MANTER_NAO_LIDAS` no FindOrCreateTicketService).
 *
 * Nasce DESLIGADA: muda o que a equipe inteira vê na lista. Só "enabled" liga.
 */
export const CHAVE_LIDA_SO_PELO_VENDEDOR = "lidaSoPeloVendedor";

export const lidaSoPeloVendedorLigada = (valor?: string | null): boolean =>
  String(valor || "").trim() === "enabled";

/** Na dúvida (falha de banco) responde NÃO: é o comportamento de sempre. */
export const lidaSoPeloVendedor = async (companyId: number): Promise<boolean> => {
  try {
    const setting = await Setting.findOne({
      where: { companyId, key: CHAVE_LIDA_SO_PELO_VENDEDOR },
      attributes: ["value"]
    });
    return lidaSoPeloVendedorLigada(setting?.value);
  } catch {
    return false;
  }
};
