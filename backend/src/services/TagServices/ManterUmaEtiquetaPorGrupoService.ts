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
 * ## Dois jeitos de declarar um grupo
 *
 *  1. **Por prefixo no nome** — Setting `gruposDeEtiquetaExclusivos` =
 *     "FLUXO,RESULTADO,MODALIDADE". Casa toda etiqueta "<GRUPO> | <valor>" cujo
 *     grupo está na lista. Maiúscula e espaço não importam.
 *  2. **Por lista explícita de etiquetas** — Setting
 *     `gruposDeEtiquetaExclusivosLista` (JSON) =
 *     `[{"grupo":"IBTECH","tags":["IBTECH Ponta Negra","IBTECH Adrianópolis"]}]`.
 *     Pra quando as etiquetas NÃO seguem o padrão "<GRUPO> | <valor>" e não dá
 *     pra renomear (ex.: o cliente filtra pelo nome literal "IBTECH Ponta
 *     Negra"). As etiquetas listadas viram um grupo exclusivo mantendo o nome.
 *     (Igor/IBTECH, 07/11/2026: duas unidades no mesmo lead — Adrianópolis +
 *     Ponta Negra. Ele filtra pelo nome, então renomear pra "IBTECH | ..."
 *     quebraria o filtro.)
 *
 * Sem nenhuma das duas Settings nada muda — e grupo fora delas segue acumulando
 * (ASSUNTO pode ser reparo E troca na mesma conversa).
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
export const CHAVE_GRUPOS_EXCLUSIVOS_LISTA = "gruposDeEtiquetaExclusivosLista";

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

/** Um grupo exclusivo definido por lista de etiquetas (não pelo prefixo do nome). */
export interface GrupoListaExclusivo {
  grupo: string;
  tags: string[];
}

/**
 * Lê o Setting `gruposDeEtiquetaExclusivosLista` (JSON). Tolera lixo: valor
 * inválido, não-array, item sem `grupo` ou sem `tags` são descartados — nunca
 * lança (um JSON quebrado não pode derrubar a aplicação de etiqueta).
 */
export const lerGruposLista = (valor?: string | null): GrupoListaExclusivo[] => {
  const txt = String(valor || "").trim();
  if (!txt) return [];
  try {
    const bruto = JSON.parse(txt);
    if (!Array.isArray(bruto)) return [];
    return bruto
      .map((g: unknown) => {
        const o = (g && typeof g === "object" ? g : {}) as { grupo?: unknown; tags?: unknown };
        const grupo = String(o.grupo || "").trim();
        const tags = Array.isArray(o.tags)
          ? o.tags.map(t => String(t || "").trim()).filter(Boolean)
          : [];
        return { grupo, tags };
      })
      .filter(g => g.grupo && g.tags.length);
  } catch {
    return [];
  }
};

export const gruposExclusivosDaEmpresa = async (companyId: number): Promise<Set<string>> => {
  const s = await Setting.findOne({ where: { companyId, key: CHAVE_GRUPOS_EXCLUSIVOS } });
  return lerGruposExclusivos(s?.value);
};

export const gruposListaDaEmpresa = async (companyId: number): Promise<GrupoListaExclusivo[]> => {
  const s = await Setting.findOne({ where: { companyId, key: CHAVE_GRUPOS_EXCLUSIVOS_LISTA } });
  return lerGruposLista(s?.value);
};

/** Resolve o GRUPO de uma etiqueta: pela lista explícita primeiro, senão pelo prefixo (se o grupo do prefixo estiver ligado). `null` = não pertence a grupo exclusivo. */
export type ResolverDeGrupo = (nome?: string | null) => string | null;

export const montarResolverDeGrupo = (
  prefixos: Set<string>,
  listas: GrupoListaExclusivo[]
): ResolverDeGrupo => {
  // Mapa nome-da-etiqueta (normalizado) → grupo (normalizado), da lista explícita.
  const porNome = new Map<string, string>();
  for (const g of listas) {
    const grupo = limpar(g.grupo);
    if (!grupo) continue;
    for (const t of g.tags) {
      const nome = limpar(t);
      if (nome) porNome.set(nome, grupo);
    }
  }
  return (nome?: string | null): string | null => {
    const daLista = porNome.get(limpar(nome));
    if (daLista) return daLista; // lista explícita vence o prefixo
    const g = grupoDaEtiqueta(nome);
    return g && prefixos.has(g) ? g : null;
  };
};

/**
 * Função PURA: dadas as etiquetas que acabaram de entrar (em ordem) e as que o
 * atendimento tem agora, quais tirar. `resolver` diz a que grupo exclusivo cada
 * etiqueta pertence (ou `null`).
 */
export const etiquetasParaTirar = (
  adicionadas: { id: number; name: string }[],
  atuais: { id: number; name: string; fixa?: boolean }[],
  resolver: ResolverDeGrupo
): number[] => {
  const vencedora = new Map<string, number>();
  for (const t of adicionadas) {
    const g = resolver(t.name);
    if (g) vencedora.set(g, Number(t.id));
  }
  if (!vencedora.size) return [];
  return atuais
    .filter(t => {
      // Etiqueta que trava o agente (`manterAgentePausado`) só sai pela mão de
      // alguém: trocada por outra do grupo, ela retomaria a IA sozinha no meio do
      // atendimento humano (RC Tech 18/11, "ASSUNTO | Diverso" posta à mão e o
      // classificador marcando outro ASSUNTO pela fala da equipe).
      if (t.fixa) return false;
      const g = resolver(t.name);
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

    const [prefixos, listas] = await Promise.all([
      gruposExclusivosDaEmpresa(companyId),
      gruposListaDaEmpresa(companyId)
    ]);
    if (!prefixos.size && !listas.length) return [];
    const resolver = montarResolverDeGrupo(prefixos, listas);

    const vinculos = await TicketTag.findAll({ where: { ticketId }, attributes: ["tagId"], raw: true });
    const ids = Array.from(new Set([...postas, ...vinculos.map(v => Number(v.tagId))]));
    const tags = await Tag.findAll({
      where: { id: { [Op.in]: ids }, companyId, kanban: 0 },
      attributes: ["id", "name", "manterAgentePausado"],
      raw: true
    });
    const porId = new Map(
      tags.map(t => [
        Number(t.id),
        { id: Number(t.id), name: String(t.name), fixa: !!(t as any).manterAgentePausado }
      ])
    );

    const novas = postas.map(id => porId.get(id)).filter(Boolean) as { id: number; name: string }[];
    const atuais = vinculos.map(v => porId.get(Number(v.tagId))).filter(Boolean) as { id: number; name: string }[];
    const tirar = etiquetasParaTirar(novas, atuais, resolver);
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
