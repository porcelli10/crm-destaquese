import { Op } from "sequelize";
import Setting from "../../models/Setting";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { logger } from "../../utils/logger";

/**
 * UMA etiqueta por GRUPO no atendimento — pedido do RC Tech (29/10/2026).
 *
 * A empresa organiza etiquetas em grupos pelo nome, "<GRUPO> | <valor>"
 * ("FLUXO | Ag. Envio", "FLUXO | Apare. Enviado"...). Alguns grupos são
 * ESTADO (FLUXO, RESULTADO): o atendimento está em um passo só. Sem isto, cada
 * passo novo somava ao anterior e o card juntava cinco FLUXO — o painel deixava
 * de dizer em que pé a conversa está.
 *
 * ## Liga por empresa, e por grupo
 *
 * Setting `gruposDeEtiquetaExclusivos` = "FLUXO,RESULTADO,MODALIDADE". Sem ela
 * nada muda — e grupo fora da lista segue acumulando (ASSUNTO pode ser reparo E
 * troca na mesma conversa). Maiúscula e espaço não importam no nome do grupo.
 *
 * ## A que ENTROU vence
 *
 * Chamado depois de gravar as etiquetas novas: tira do atendimento as OUTRAS do
 * mesmo grupo. Se entraram duas do mesmo grupo de uma vez, vale a última da
 * lista. Só etiqueta comum (`kanban 0`): coluna do funil tem régua própria.
 *
 * Devolve os ids tirados, para quem chama repassar como `removidas` ao
 * `reagirAEtiquetasDoAtendimento` (a etiqueta de pausa tirada assim retoma o
 * agente como se tirada à mão). Nunca lança: a etiqueta nova já foi gravada, e
 * falhar aqui não pode desfazer isso.
 */
export const CHAVE_GRUPOS_EXCLUSIVOS = "gruposDeEtiquetaExclusivos";

const limpar = (s?: string | null): string =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

/** "FLUXO | Ag. Envio" → "fluxo"; nome sem " | " não tem grupo. */
export const grupoDaEtiqueta = (nome?: string | null): string | null => {
  const n = String(nome || "");
  const i = n.indexOf("|");
  if (i <= 0) return null;
  const grupo = limpar(n.slice(0, i));
  return grupo && limpar(n.slice(i + 1)) ? grupo : null;
};

export const lerGruposExclusivos = (valor?: string | null): Set<string> =>
  new Set(
    String(valor || "")
      .split(/[,;\n]+/)
      .map(limpar)
      .filter(Boolean)
  );

export const gruposExclusivosDaEmpresa = async (companyId: number): Promise<Set<string>> => {
  const s = await Setting.findOne({ where: { companyId, key: CHAVE_GRUPOS_EXCLUSIVOS } });
  return lerGruposExclusivos(s?.value);
};

/**
 * Função PURA: dadas as etiquetas que acabaram de entrar (em ordem) e as que o
 * atendimento tem agora, quais tirar.
 */
export const etiquetasParaTirar = (
  adicionadas: { id: number; name: string }[],
  atuais: { id: number; name: string }[],
  grupos: Set<string>
): number[] => {
  const vencedora = new Map<string, number>();
  for (const t of adicionadas) {
    const g = grupoDaEtiqueta(t.name);
    if (g && grupos.has(g)) vencedora.set(g, Number(t.id));
  }
  if (!vencedora.size) return [];
  return atuais
    .filter(t => {
      const g = grupoDaEtiqueta(t.name);
      return !!g && vencedora.has(g) && vencedora.get(g) !== Number(t.id);
    })
    .map(t => Number(t.id));
};

interface Request {
  ticketId: number;
  companyId: number;
  /** ids das etiquetas que ENTRARAM, na ordem (a última de um grupo vence) */
  adicionadas: number[];
}

const ManterUmaEtiquetaPorGrupo = async ({ ticketId, companyId, adicionadas }: Request): Promise<number[]> => {
  try {
    const postas = (adicionadas || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
    if (!ticketId || !companyId || !postas.length) return [];

    const grupos = await gruposExclusivosDaEmpresa(companyId);
    if (!grupos.size) return [];

    const vinculos = await TicketTag.findAll({ where: { ticketId }, attributes: ["tagId"], raw: true });
    const ids = Array.from(new Set([...postas, ...vinculos.map(v => Number(v.tagId))]));
    const tags = await Tag.findAll({
      where: { id: { [Op.in]: ids }, companyId, kanban: 0 },
      attributes: ["id", "name"],
      raw: true
    });
    const porId = new Map(tags.map(t => [Number(t.id), { id: Number(t.id), name: String(t.name) }]));

    const novas = postas.map(id => porId.get(id)).filter(Boolean) as { id: number; name: string }[];
    const atuais = vinculos.map(v => porId.get(Number(v.tagId))).filter(Boolean) as { id: number; name: string }[];
    const tirar = etiquetasParaTirar(novas, atuais, grupos);
    if (!tirar.length) return [];

    await TicketTag.destroy({ where: { ticketId, tagId: { [Op.in]: tirar } } });
    logger.info(
      `[etiqueta-grupo] ticket ${ticketId}: ${tirar.map(id => `"${porId.get(id)?.name}"`).join(", ")} saiu(ram) — uma por grupo (empresa ${companyId})`
    );
    return tirar;
  } catch (err) {
    logger.error(`[etiqueta-grupo] falha no ticket ${ticketId} (empresa ${companyId}): ${err}`);
    return [];
  }
};

export default ManterUmaEtiquetaPorGrupo;
