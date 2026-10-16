import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import KanbanAutomation from "../../models/KanbanAutomation";
import { webhooksParaAConexao } from "../AutomationWebhookServices/ListAutomationWebhooksService";
import { listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import { listIaSolutionTemplates } from "../IaSolutionServices/iaSolutionApi";
import { logger } from "../../utils/logger";

/*
 * API externa (token da conexão) para o botão "Recuperação de orçamento" do
 * sistema de agentes (16/10/2026). Antes, ligar a recuperação era rodar um
 * script na mão; o botão precisa saber, sem ninguém abrir o CRM:
 *
 * - se a conexão aceita template (oficial com WABA, ou iaSolution) — sem isso
 *   os follow-ups de 1 e 2 dias não têm o que mandar;
 * - se há webhook de automação cobrindo a conexão — sem ele "pausar/retomar o
 *   agente" das colunas não chega ao agente (casos Kesley e Victor, 16/10: a
 *   automação rodava "parcial" com "nenhum agente configurado nesta conexão");
 * - o status dos templates na Meta (aguardando, aprovado, reprovado);
 * - e poder DESATIVAR/reativar uma automação ao desligar/religar o botão.
 *
 * O webhook volta como booleano: a URL leva o secret do agente e não sai daqui.
 */

async function conexao(whatsappId: number) {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) throw new AppError("Não foi possível realizar a operação", 404);
  return whatsapp;
}

/** A conexão consegue criar/mandar template da Meta? */
export const aceitaTemplate = (w: { channel?: string | null; officialWabaId?: string | null }): boolean =>
  (w.channel === "official" && !!w.officialWabaId) || w.channel === "iasolution";

export async function InfoDaConexaoViaApi(whatsappId: number) {
  const w = await conexao(whatsappId);
  const destinos = await webhooksParaAConexao(w.companyId, w.id);
  return {
    whatsappId: w.id,
    name: w.name,
    channel: w.channel,
    templates: aceitaTemplate(w as any),
    webhookAgente: destinos.length > 0
  };
}

export async function ListarTemplatesViaApi(whatsappId: number) {
  const w = await conexao(whatsappId);
  if (!aceitaTemplate(w as any)) throw new AppError("Esta conexão não tem templates (precisa ser oficial)", 400);
  const lista = w.channel === "iasolution" ? await listIaSolutionTemplates(w) : await listOfficialTemplates(w);
  return (lista || []).map((t: any) => ({
    name: String(t.name),
    status: String(t.status || "").toUpperCase(),
    category: t.category ?? null,
    language: t.language ?? null,
    rejectedReason: t.rejected_reason ?? t.rejectedReason ?? null
  }));
}

export async function AtivarAutomacaoViaApi(whatsappId: number, automationId: number, active: boolean) {
  const w = await conexao(whatsappId);
  const auto = await KanbanAutomation.findOne({ where: { id: Number(automationId), companyId: w.companyId } });
  if (!auto) throw new AppError("Automação não encontrada nesta empresa", 404);
  if (Boolean(auto.active) !== active) {
    await auto.update({ active });
    logger.info(`[kanban-api] conexão ${whatsappId} ${active ? "ativou" : "desativou"} a automação "${auto.name}" (${auto.id})`);
  }
  return { id: auto.id, name: auto.name, active };
}
