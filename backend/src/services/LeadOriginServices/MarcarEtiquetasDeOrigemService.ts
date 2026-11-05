import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import TicketOrigin from "../../models/TicketOrigin";
import TicketReferral from "../../models/TicketReferral";
import { ehNomeAgrupado, ehNomeExato } from "../../helpers/etiquetaDeOrigem";
import { logger } from "../../utils/logger";

/**
 * Etiquetas de ORIGEM no card — a PLATAFORMA ("Meta", "Google"...) e a
 * CAMPANHA da regra de frase ("Maxtec Ariston", "ad3"...). Decisão do Fábio
 * (05/11/2026): quem etiqueta origem é o CRM, para todas as empresas; o agente
 * de IA não etiqueta mais origem.
 *
 * ## Por que saiu do agente
 *
 * O agente só via a FRASE da 1ª mensagem. Na IBTECH, "Gostaria de consertar meu
 * samsung!" estava mapeada para "Google", mas é o texto pronto de um anúncio
 * Click-to-WhatsApp da Meta: 562 de 563 atendimentos com essa frase traziam o
 * referral do anúncio, e o card ganhava "Google" (às vezes "Meta" E "Google").
 * A mesma frase serve a duas plataformas; só o CRM tem a PROVA.
 *
 * ## A prova manda
 *
 * Mesma precedência do relatório (`PLATAFORMA_SQL`): referral da Meta → "meta";
 * senão a plataforma gravada em `TicketOrigins` (código do clique ou frase).
 * Origem "outro" não vira etiqueta de plataforma — não se afirma o que não se
 * sabe. Etiqueta de OUTRA plataforma no atendimento sai: ela contradiz a prova.
 *
 * ## Campanha só da regra de frase
 *
 * A campanha vira etiqueta quando a origem veio de uma regra (`ruleId`) que tem
 * campanha — é o que o agente fazia (frase → etiqueta). A campanha do clique
 * (`utm_campaign`, `gad_campaignid`) fica no relatório: são nomes técnicos e
 * ids numéricos ("24047418162") que viraram dezenas de etiquetas sem uso.
 *
 * ## Cria a etiqueta que falta
 *
 * Sem "Meta" (ou "Meta Ads", "ORIGEM | Meta") na empresa, o CRM cria "Meta".
 * Coluna do Kanban (`kanban 1`) nunca serve: etiquetar nela moveria o card.
 *
 * Nunca lança: roda depois de a origem estar gravada.
 */

interface PlataformaEtiquetavel {
  /** Nome da etiqueta quando o CRM precisa criá-la. */
  nome: string;
  /** Nomes que já valem como a etiqueta da plataforma (exato ou "<grupo> | nome"). */
  aceitos: string[];
  cor: string;
}

export const ETIQUETAS_DE_PLATAFORMA: Record<string, PlataformaEtiquetavel> = {
  meta: { nome: "Meta", aceitos: ["meta", "meta ads"], cor: "#1877F2" },
  google: { nome: "Google", aceitos: ["google", "google ads"], cor: "#EA4335" },
  instagram: { nome: "Instagram", aceitos: ["instagram"], cor: "#C13584" },
  tiktok: { nome: "TikTok", aceitos: ["tiktok", "tiktok ads"], cor: "#111111" },
  site: { nome: "Site", aceitos: ["site"], cor: "#6B7280" }
};

const COR_DA_CAMPANHA = "#5C59A0";

type TagLeve = { id: number; name: string; kanban?: number | null };

const limpar = (s?: string | null): string =>
  String(s || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

const ehEtiquetaComum = (t: TagLeve): boolean => Number(t.kanban || 0) !== 1;

/** A plataforma do atendimento, pela prova. Pura. */
export const plataformaDoAtendimento = (
  temReferral: boolean,
  plataformaGravada?: string | null
): string | null => {
  if (temReferral) return "meta";
  const p = limpar(plataformaGravada);
  return ETIQUETAS_DE_PLATAFORMA[p] ? p : null;
};

/**
 * O nome da etiqueta de uma campanha, ou null. Pura.
 * - " | " no nome faria a etiqueta virar GRUPO (ver ManterUmaEtiquetaPorGrupo):
 *   "maxtec (lg | samsung)" seria lida como grupo "maxtec (lg". Vira " / ".
 * - Só dígitos é id de campanha, não nome.
 */
export const nomeDaEtiquetaDeCampanha = (campanha?: string | null): string | null => {
  const nome = String(campanha || "")
    .replace(/\s*\|\s*/g, " / ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80)
    .trim();
  if (!nome || /^\d+$/.test(nome)) return null;
  return nome;
};

/** A etiqueta da empresa que vale para a plataforma: exato vence agrupado; coluna não vale. Pura. */
export const acharEtiquetaDaPlataforma = <T extends TagLeve>(
  tags: T[],
  plataforma: string
): T | null => {
  const def = ETIQUETAS_DE_PLATAFORMA[plataforma];
  if (!def) return null;
  const comuns = tags.filter(ehEtiquetaComum);
  for (const alvo of def.aceitos) {
    const t = comuns.find(x => ehNomeExato(x.name, alvo));
    if (t) return t;
  }
  for (const alvo of def.aceitos) {
    const t = comuns.find(x => ehNomeAgrupado(x.name, alvo));
    if (t) return t;
  }
  return null;
};

/** Todas as etiquetas da empresa que são de ALGUMA plataforma (para tirar as que contradizem). Pura. */
export const etiquetasDePlataforma = <T extends TagLeve>(tags: T[]): Map<number, string> => {
  const mapa = new Map<number, string>();
  for (const t of tags.filter(ehEtiquetaComum)) {
    for (const [plataforma, def] of Object.entries(ETIQUETAS_DE_PLATAFORMA)) {
      if (def.aceitos.some(a => ehNomeExato(t.name, a) || ehNomeAgrupado(t.name, a))) {
        mapa.set(Number(t.id), plataforma);
        break;
      }
    }
  }
  return mapa;
};

/**
 * Cria a etiqueta e resolve a corrida: duas mensagens criando "Meta" ao mesmo
 * tempo deixariam duas etiquetas iguais. Depois de criar, a de menor id vence e
 * a nossa, se sobrou, é apagada (ainda não tem nenhum atendimento).
 */
const criarEtiqueta = async (companyId: number, nome: string, cor: string): Promise<TagLeve> => {
  const nova = await Tag.create({ name: nome, color: cor, companyId, kanban: 0 } as any);
  const iguais = (await Tag.findAll({
    where: { companyId, kanban: { [Op.or]: [0, null] } } as any,
    attributes: ["id", "name", "kanban"],
    raw: true
  })) as unknown as TagLeve[];
  const vencedora = iguais
    .filter(t => limpar(t.name) === limpar(nome))
    .sort((a, b) => Number(a.id) - Number(b.id))[0];
  if (vencedora && Number(vencedora.id) !== Number(nova.id)) {
    await Tag.destroy({ where: { id: nova.id } }).catch(() => undefined);
    return vencedora;
  }
  logger.info(`Etiqueta de origem criada: "${nome}" (empresa ${companyId})`);
  return { id: Number(nova.id), name: nome, kanban: 0 };
};

const MarcarEtiquetasDeOrigem = async (ticketIds: number[], companyId: number): Promise<number> => {
  try {
    const ids = Array.from(new Set((ticketIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0)));
    if (!ids.length || !companyId) return 0;

    const [referrals, origens] = await Promise.all([
      TicketReferral.findAll({ where: { ticketId: { [Op.in]: ids } }, attributes: ["ticketId"], raw: true }),
      TicketOrigin.findAll({
        where: { ticketId: { [Op.in]: ids }, companyId },
        attributes: ["ticketId", "plataforma", "campanha", "ruleId"],
        raw: true
      })
    ]);
    const comReferral = new Set((referrals as any[]).map(r => Number(r.ticketId)));
    const origemPorTicket = new Map<number, any>((origens as any[]).map(o => [Number(o.ticketId), o]));

    // O que cada atendimento deve ter.
    const desejo = ids
      .map(ticketId => {
        const o = origemPorTicket.get(ticketId);
        return {
          ticketId,
          plataforma: plataformaDoAtendimento(comReferral.has(ticketId), o?.plataforma),
          campanha: o?.ruleId ? nomeDaEtiquetaDeCampanha(o?.campanha) : null
        };
      })
      .filter(d => d.plataforma || d.campanha);
    if (!desejo.length) return 0;

    const tags = (await Tag.findAll({
      where: { companyId },
      attributes: ["id", "name", "kanban"],
      raw: true
    })) as unknown as TagLeve[];

    // Resolve (ou cria) cada etiqueta UMA vez.
    const porPlataforma = new Map<string, TagLeve>();
    for (const p of Array.from(new Set(desejo.map(d => d.plataforma).filter(Boolean) as string[]))) {
      const def = ETIQUETAS_DE_PLATAFORMA[p];
      porPlataforma.set(p, acharEtiquetaDaPlataforma(tags, p) || (await criarEtiqueta(companyId, def.nome, def.cor)));
    }
    const porCampanha = new Map<string, TagLeve>();
    for (const c of Array.from(new Set(desejo.map(d => d.campanha).filter(Boolean) as string[]))) {
      const existente = tags.filter(ehEtiquetaComum).find(t => limpar(t.name) === limpar(c));
      porCampanha.set(c, existente || (await criarEtiqueta(companyId, c, COR_DA_CAMPANHA)));
    }

    const pares: { ticketId: number; tagId: number }[] = [];
    for (const d of desejo) {
      if (d.plataforma) pares.push({ ticketId: d.ticketId, tagId: Number(porPlataforma.get(d.plataforma)!.id) });
      if (d.campanha) pares.push({ ticketId: d.ticketId, tagId: Number(porCampanha.get(d.campanha)!.id) });
    }

    // Tira a etiqueta de OUTRA plataforma: ela contradiz a prova.
    const daPlataforma = etiquetasDePlataforma(tags);
    for (const [p, t] of Array.from(porPlataforma.entries())) daPlataforma.set(Number(t.id), p);
    const contradizem: { ticketId: number; tagIds: number[] }[] = desejo
      .filter(d => d.plataforma)
      .map(d => ({
        ticketId: d.ticketId,
        tagIds: Array.from(daPlataforma.entries())
          .filter(([, p]) => p !== d.plataforma)
          .map(([id]) => id)
      }))
      .filter(x => x.tagIds.length);
    for (const x of contradizem) {
      await TicketTag.destroy({ where: { ticketId: x.ticketId, tagId: { [Op.in]: x.tagIds } } as any });
    }

    // Grava sem duplicar (TicketTags não tem índice único).
    const ja = await TicketTag.findAll({
      where: {
        ticketId: { [Op.in]: desejo.map(d => d.ticketId) },
        tagId: { [Op.in]: Array.from(new Set(pares.map(p => p.tagId))) }
      },
      attributes: ["ticketId", "tagId"],
      raw: true
    });
    const tem = new Set((ja as any[]).map(t => `${Number(t.ticketId)}:${Number(t.tagId)}`));
    const vistos = new Set<string>();
    const faltam = pares.filter(p => {
      const k = `${p.ticketId}:${p.tagId}`;
      if (tem.has(k) || vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
    if (faltam.length) {
      await TicketTag.bulkCreate(faltam as any);
      logger.info(`Etiquetas de origem: ${faltam.length} aplicada(s) (empresa ${companyId})`);
    }
    return faltam.length;
  } catch (err) {
    logger.error(`Falha ao etiquetar a origem (empresa ${companyId}): ${err}`);
    return 0;
  }
};

export default MarcarEtiquetasDeOrigem;
