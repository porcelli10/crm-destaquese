import GoogleCredential from "../../models/GoogleCredential";
import { renovarAccessToken } from "./googleCalendarApi";
import { temEscopoDeEscrita } from "../../helpers/compromissoDoGoogle";

/*
 * Token e agenda de escrita, num módulo SEM `config/auth`.
 *
 * Moravam no `GoogleCalendarService`, que importa `config/auth` (o `state`
 * assinado do OAuth) — e aquele módulo aborta na carga sem `JWT_SECRET`. A
 * previsão de entrega da O.S. vai para a agenda a partir dos serviços de O.S.,
 * que muita coisa importa (automações do Kanban, controllers); puxar o OAuth
 * junto derrubaria a carga de todos eles nos testes sem nada ter a ver.
 */

/**
 * Devolve um token de acesso válido, renovando se preciso.
 *
 * A margem de 60s evita o token que passa na checagem e vence no meio da
 * chamada seguinte.
 */
export const tokenValido = async (credential: GoogleCredential): Promise<string> => {
  const margem = 60 * 1000;
  const vencido =
    !credential.accessToken ||
    !credential.expiresAt ||
    new Date(credential.expiresAt).getTime() - margem <= Date.now();

  if (!vencido) return credential.accessToken;

  const { accessToken, expiresAt, scopes } = await renovarAccessToken(
    credential.refreshToken
  );

  // A renovação também traz o `scope`. É por aqui que as conexões gravadas
  // antes desta coluna existir se declaram sozinhas — sem backfill, sem
  // palpite: na primeira renovação elas passam a dizer que são de leitura.
  await credential.update({
    accessToken,
    expiresAt,
    ...(scopes ? { scopes } : {})
  });

  return accessToken;
};

/* -------------------------------------------------------------------------
 * Escrita AUTOMÁTICA (sem ninguém clicando): a previsão de entrega da O.S.
 * ---------------------------------------------------------------------- */

export type AgendaParaEscrita =
  | { ok: true; accessToken: string; calendarId: string; fuso: string | null }
  | { ok: false; motivo: string };

/**
 * A agenda em que o CRM pode escrever sozinho — a MESMA da tela de
 * Agendamentos (`calendarId` escolhido pelo admin, `primary` se ninguém
 * escolheu), com token válido e escopo de escrita.
 *
 * Não lança para "não conectada" / "só leitura": quem chama é um processo de
 * fundo, e sem agenda o certo é seguir em frente calado (com o motivo para o
 * log), não acusar erro numa O.S. que salvou certo. Falha do Google na
 * renovação do token, sim, lança — quem chama registra.
 */
export const AgendaParaEscritaService = async (
  companyId: number
): Promise<AgendaParaEscrita> => {
  const credential = await GoogleCredential.findOne({ where: { companyId } });

  if (!credential) return { ok: false, motivo: "agenda do Google não conectada" };
  if (!temEscopoDeEscrita(credential.scopes)) {
    return { ok: false, motivo: "agenda conectada só para leitura (reconectar)" };
  }

  const accessToken = await tokenValido(credential);

  return {
    ok: true,
    accessToken,
    calendarId: credential.calendarId || "primary",
    // O fuso DA AGENDA (gravado ao escolher a agenda em Agendamentos).
    fuso: credential.calendarTimeZone || null
  };
};
