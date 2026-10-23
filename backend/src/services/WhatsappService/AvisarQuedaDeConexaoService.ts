import Whatsapp from "../../models/Whatsapp";
import Company from "../../models/Company";
import Setting from "../../models/Setting";
import { sendText } from "../UazapiServices/uazapiApi";
import { logger } from "../../utils/logger";

/**
 * Aviso de QUEDA DE CONEXÃO no grupo do time da agência (2026-10-23).
 *
 * Jaqueline ficou 48 h e o William ~9 dias desconectados sem ninguém saber —
 * a IA não recebe nem envia nada e o lojista só percebe quando "o movimento
 * caiu". O agente já detecta o SILÊNCIO pelo volume (3 h úteis); este é o aviso
 * imediato, na origem: a conexão virou DISCONNECTED (uazapi, offboard do coex,
 * token do Instagram recusado) e continuou assim por 5 minutos.
 *
 * O destino é o MESMO grupo do aviso de OpenAI sem crédito do agente, enviado
 * pela mesma instância uazapi. Ficam nas configurações da empresa 1 (agência):
 *   alertaConexaoGrupoJid    — o JID do grupo do time (…@g.us);
 *   alertaConexaoWhatsappId  — id da conexão uazapi que manda o aviso.
 *   alertaConexaoUazapiToken — (alternativa) token da instância uazapi que manda o aviso.
 * Sem o grupo e um remetente, não avisa nada (desligado).
 *
 * A espera de 5 min segura a oscilação (o uazapi às vezes cai e volta sozinho).
 * Estado em memória: reiniciar o backend no meio da espera perde o aviso —
 * aceitável, o alerta de silêncio do agente é a rede de segurança.
 */

export const ESPERA_QUEDA_MS = 5 * 60_000;
const EMPRESA_AGENCIA = 1;

/** Conexões já avisadas (até voltar a CONNECTED) e esperas em andamento. */
const avisadas = new Set<number>();
const esperando = new Map<number, NodeJS.Timeout>();

const lerSetting = async (key: string): Promise<string> => {
  const s = await Setting.findOne({ where: { companyId: EMPRESA_AGENCIA, key } });
  return String(s?.value || "").trim();
};

export const textoQueda = (empresa: string, conexao: string, canal: string, motivo: string): string =>
  `🔌 *Conexão caiu — ${empresa}*\n` +
  `Conexão: ${conexao} (${canal}) — desconectada há 5 min (${motivo}).\n` +
  `Enquanto isso a IA não recebe nem envia mensagens. Reconectem em Conexões no CRM.`;

const enviarAviso = async (whatsappId: number, motivo: string): Promise<void> => {
  try {
    esperando.delete(whatsappId);
    const w = await Whatsapp.findByPk(whatsappId, { include: [{ model: Company, attributes: ["id", "name"] }] });
    if (!w || w.status === "CONNECTED") return;
    const empresa = String((w as any).company?.name || `empresa ${w.companyId}`);
    if (/^teste$/i.test(empresa.trim()) || w.companyId === EMPRESA_AGENCIA) return;

    const grupo = await lerSetting("alertaConexaoGrupoJid");
    if (!grupo) return;
    // O número que manda os alertas da agência não é conexão do CRM (é a instância do aviso
    // de OpenAI sem crédito, no mesmo servidor uazapi): o token pode vir direto na config.
    let token = await lerSetting("alertaConexaoUazapiToken");
    if (!token) {
      const remetenteId = Number(await lerSetting("alertaConexaoWhatsappId"));
      token = remetenteId ? String((await Whatsapp.findByPk(remetenteId))?.uazapiToken || "") : "";
    }
    if (!token) {
      logger.warn("[queda-conexao] sem token do remetente (alertaConexaoUazapiToken/alertaConexaoWhatsappId) — aviso não enviado");
      return;
    }

    await sendText(token, grupo, textoQueda(empresa, w.name, w.channel || "?", motivo));
    avisadas.add(whatsappId);
    logger.info(`[queda-conexao] aviso enviado: conexão ${whatsappId} (${empresa})`);
  } catch (err: any) {
    logger.warn(`[queda-conexao] falhou ao avisar a conexão ${whatsappId}: ${err?.message || err}`);
  }
};

/**
 * A conexão caiu: avisa o grupo do time se ela continuar caída daqui a 5 min.
 * NUNCA lança e não espera: roda dentro de handlers de webhook.
 */
export const conexaoCaiu = (whatsappId: number, motivo: string): void => {
  try {
    if (avisadas.has(whatsappId) || esperando.has(whatsappId)) return;
    const t = setTimeout(() => void enviarAviso(whatsappId, motivo), ESPERA_QUEDA_MS);
    t.unref?.();
    esperando.set(whatsappId, t);
  } catch {
    /* aviso é best-effort */
  }
};

/** A conexão voltou: cancela a espera e libera um próximo aviso. */
export const conexaoVoltou = (whatsappId: number): void => {
  const t = esperando.get(whatsappId);
  if (t) clearTimeout(t);
  esperando.delete(whatsappId);
  avisadas.delete(whatsappId);
};
