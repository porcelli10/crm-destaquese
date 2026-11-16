import KanbanAutomation from "../../models/KanbanAutomation";
import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelStep from "../../models/MessageFunnelStep";
import { chaveDoCampoDoCard } from "../../helpers/variaveisDaCampanha";
import { logger } from "../../utils/logger";

const lerJson = (bruto: unknown): any => {
  if (!bruto) return null;
  if (typeof bruto === "object") return bruto;
  try {
    return JSON.parse(String(bruto));
  } catch {
    return null;
  }
};

const camposDoMapa = (mapa: any): string[] =>
  mapa && typeof mapa === "object"
    ? Object.values(mapa)
        .filter((c: any) => c?.origem === "card" && String(c.campo || "").trim())
        .map((c: any) => String(c.campo).trim())
    : [];

/**
 * Os nomes dos campos do card que algum template de automação usa como
 * variável ("Valor da promoção", "Cupom").
 *
 * É o que o detalhe do card usa para mostrar esses campos já prontos para
 * preencher: sem isso, quem configurou a automação teria de lembrar o nome
 * EXATO do campo em cada card, e um campo com nome diferente deixaria o
 * template sem enviar.
 *
 * Varre as ações das automações do Kanban e os passos dos funis da empresa.
 * Deduplica por nome (maiúscula e acento não contam) e nunca lança.
 */
const CamposDoCardUsadosEmTemplatesService = async (
  companyId: number
): Promise<string[]> => {
  const porChave = new Map<string, string>();
  const juntar = (nomes: string[]) =>
    nomes.forEach(nome => {
      const chave = chaveDoCampoDoCard(nome);
      if (chave && !porChave.has(chave)) porChave.set(chave, nome);
    });

  try {
    const automacoes = await KanbanAutomation.findAll({
      where: { companyId, active: true },
      attributes: ["actions"]
    });
    automacoes.forEach(auto => {
      const acoes = lerJson(auto.actions);
      (Array.isArray(acoes) ? acoes : []).forEach((a: any) => {
        if (a?.type === "template") juntar(camposDoMapa(lerJson(a.templateVariables)));
      });
    });

    const passos = await MessageFunnelStep.findAll({
      attributes: ["templateVariables"],
      include: [
        { model: MessageFunnel, where: { companyId }, attributes: [], required: true }
      ]
    });
    passos.forEach(p => juntar(camposDoMapa(lerJson(p.templateVariables))));
  } catch (err: any) {
    logger.warn(`[campos-do-card] não consegui listar: ${err?.message}`);
  }

  return Array.from(porChave.values()).sort((a, b) => a.localeCompare(b));
};

export default CamposDoCardUsadosEmTemplatesService;
