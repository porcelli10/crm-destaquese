/**
 * Aviso ao cliente quando a O.S. do GestãoClick MUDA de situação — as regras
 * puras (o que não fala com rede). Pedido da Rei do Celular (23/10/2026):
 * "LIBERADO PARA CONSERTO" e "APARELHO PRONTO" avisam o cliente no WhatsApp.
 *
 * É o mesmo recurso que a O.S. do PRÓPRIO CRM já tem desde 2026-07-27 (botão
 * "Avisos"), para quem guarda as O.S. no GestãoClick. O GestãoClick não manda
 * webhook de mudança de situação, então quem descobre a mudança é uma consulta
 * periódica (`AvisarSituacaoDaOsGestaoClickService`).
 *
 * Config em `GestaoClickIntegrations.osRegras.avisos` (JSON, sem migração),
 * nasce vazia = nada avisa.
 */

export interface TemplateDoAviso {
  /** nome do template aprovado na Meta — usado só com a janela de 24h FECHADA */
  nome: string;
  idioma?: string;
  /** o que vai em {{1}}, {{2}}… do corpo: cliente | numero | equipamento | total | link */
  variaveis?: string[];
}

export interface AvisoDeSituacao {
  /** id da situação no GestãoClick (`GET situacoes_ordens_servicos`) */
  situacaoId: string;
  /** texto livre, com {{cliente}} {{numero}} {{equipamento}} {{total}} {{link}} */
  mensagem: string;
  template?: TemplateDoAviso;
}

/** Só os avisos com situação e mensagem; o resto é ignorado (config à mão). */
export const avisosValidos = (regras: any): AvisoDeSituacao[] => {
  const lista = Array.isArray(regras?.avisos) ? regras.avisos : [];
  return lista
    .filter(
      (a: any) =>
        a && String(a.situacaoId ?? "").trim() && String(a.mensagem ?? "").trim()
    )
    .map((a: any) => ({
      situacaoId: String(a.situacaoId).trim(),
      mensagem: String(a.mensagem),
      template:
        a.template && String(a.template.nome ?? "").trim()
          ? {
              nome: String(a.template.nome).trim(),
              idioma: String(a.template.idioma || "pt_BR"),
              variaveis: Array.isArray(a.template.variaveis)
                ? a.template.variaveis.map((v: any) => String(v))
                : []
            }
          : undefined
    }));
};

/**
 * "2026-11-03 13:58:56" do GestãoClick é hora de BRASÍLIA (medido em 03/11:
 * a O.S. 19960 marcava 13:58 às 14:21 BRT). Sem fuso, o Node leria como UTC e
 * a O.S. pareceria 3 h mais velha — e cairia fora da janela de aviso.
 */
export const instanteDoGestaoClick = (v: unknown): number | null => {
  const m = String(v ?? "").match(
    /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/
  );
  if (!m) return null;
  const t = Date.parse(
    `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6] || "00"}-03:00`
  );
  return Number.isFinite(t) ? t : null;
};

/**
 * Só avisa O.S. mexida há pouco. É a segunda trava contra a rajada (a primeira
 * é a semeadura): uma O.S. parada em "Aparelho Pronto" desde setembro nunca vira
 * mensagem, mesmo que o Redis perca a memória do que já foi visto.
 */
export const JANELA_DO_AVISO_MS = 6 * 60 * 60 * 1000;

export const mexidaHaPouco = (os: any, agora: number = Date.now()): boolean => {
  const t = instanteDoGestaoClick(os?.modificado_em);
  if (t === null) return false;
  return agora - t <= JANELA_DO_AVISO_MS && t - agora <= 10 * 60 * 1000;
};

/** "KAUÃ SODRÉ DE JESUS" → "Kauã". Sem nome, vazio. */
export const primeiroNome = (nome: unknown): string => {
  const p = String(nome ?? "").trim().split(/\s+/)[0] || "";
  if (!p) return "";
  return p.charAt(0).toLocaleUpperCase("pt-BR") + p.slice(1).toLocaleLowerCase("pt-BR");
};

/** "Celular Samsung A03 core" — equipamento, marca e modelo do 1º equipamento. */
export const equipamentoDaOs = (os: any): string => {
  const eq = (os?.equipamentos || [])[0]?.equipamento || {};
  return [eq.marca, eq.modelo]
    .map(v => String(v ?? "").trim())
    .filter(Boolean)
    .join(" ") || String(eq.equipamento ?? "").trim() || "aparelho";
};

const reais = (v: unknown): string => {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return "";
  return `R$ ${n.toFixed(2).replace(".", ",")}`;
};

export const variaveisDaOs = (
  os: any,
  link: string | null
): Record<string, string> => ({
  cliente: primeiroNome(os?.nome_cliente),
  numero: String(os?.codigo ?? os?.id ?? ""),
  equipamento: equipamentoDaOs(os),
  total: reais(os?.valor_total),
  link: link || ""
});

/**
 * Troca as variáveis. Variável vazia some junto com o espaço da frente
 * ("Olá, {{cliente}}!" sem nome vira "Olá!"), em vez de deixar o buraco.
 */
export const renderizarAviso = (
  modelo: string,
  vars: Record<string, string>
): string =>
  String(modelo || "")
    .replace(/,?\s*\{\{\s*(\w+)\s*\}\}/g, (trecho, chave) => {
      const valor = vars[chave];
      if (valor) return trecho.replace(/\{\{\s*\w+\s*\}\}/, valor);
      return "";
    })
    .trim();

/** Chaves do Redis: o que já foi visto (ou avisado) e se a situação foi semeada. */
export const chaveVista = (companyId: number, situacaoId: string, osId: string) =>
  `gestaoclick:aviso:${companyId}:${situacaoId}:${osId}`;

export const chaveSemeada = (companyId: number, situacaoId: string) =>
  `gestaoclick:aviso-semeado:${companyId}:${situacaoId}`;
