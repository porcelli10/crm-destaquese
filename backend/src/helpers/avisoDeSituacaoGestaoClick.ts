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
  /**
   * PÓS-VENDA: horas a esperar depois que a O.S. entra na situação antes de
   * avisar. Ausente/0 = na hora (comportamento original: "Aparelho Pronto"
   * avisa já). O Rei do Celular quer "Pago e Retirado" 1 dia depois → 24.
   */
  atrasoHoras?: number;
  /**
   * PÓS-VENDA DE BALCÃO (Rei do Celular, 05/11): o cliente que abriu a O.S. na
   * loja e nunca escreveu no WhatsApp não é contato do CRM. Ligado, o contato é
   * CRIADO pelo celular do cadastro do GestãoClick. Desligado (padrão), quem não
   * é contato é pulado, como sempre foi. Sem janela, só sai com `template`.
   */
  criarContato?: boolean;
  /**
   * Etiqueta posta no atendimento quando o aviso SAI (mensagem ou template) —
   * ex.: "Pós Venda" (Rei do Celular, 11/11). Criada na empresa se não existir.
   * Ausente = nenhuma etiqueta, como sempre foi.
   */
  tag?: string;
}

/** `atrasoHoras`, ou `atrasoDias`×24; 0/ausente/lixo = sem atraso (avisa na hora). */
const horasDeAtraso = (a: any): number => {
  const h = Number(a?.atrasoHoras);
  if (Number.isFinite(h) && h > 0) return h;
  const d = Number(a?.atrasoDias);
  if (Number.isFinite(d) && d > 0) return d * 24;
  return 0;
};

/** Só os avisos com situação e mensagem; o resto é ignorado (config à mão). */
export const avisosValidos = (regras: any): AvisoDeSituacao[] => {
  const lista = Array.isArray(regras?.avisos) ? regras.avisos : [];
  return lista
    .filter(
      (a: any) =>
        a && String(a.situacaoId ?? "").trim() && String(a.mensagem ?? "").trim()
    )
    .map((a: any) => {
      const atrasoHoras = horasDeAtraso(a);
      return {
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
            : undefined,
        // só aparece quando há atraso: um aviso imediato fica idêntico ao de antes.
        ...(atrasoHoras > 0 ? { atrasoHoras } : {}),
        ...(a.criarContato === true ? { criarContato: true } : {}),
        ...(String(a.tag ?? "").trim() ? { tag: String(a.tag).trim() } : {})
      };
    });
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

export type DecisaoDoAtraso = "aguardar" | "enviar" | "tarde" | "sem_data";

/**
 * PÓS-VENDA: a O.S. entra na situação e o aviso só sai `atrasoMs` depois. Como
 * o GestãoClick não avisa de mudança, a rodada (5 em 5 min) pergunta a cada vez
 * se já deu a hora — por isso, diferente do aviso imediato, a O.S. em espera
 * NÃO é marcada como vista (senão nunca mais seria reavaliada):
 *
 *  - "aguardar": `modificado_em` + atraso ainda não chegou → não marca, revisita.
 *  - "enviar":   passou da hora e dentro da folga de `janelaMs` → envia e marca.
 *  - "tarde":    passou da hora há mais que a folga (serviço ficou fora do ar,
 *                cache perdido de uma O.S. velha) → marca e NÃO envia, pra não
 *                disparar um pós-venda dias atrasado.
 *  - "sem_data": O.S. sem `modificado_em` legível → marca e não envia.
 */
export const decisaoDoAtraso = (
  modificadoEm: unknown,
  atrasoMs: number,
  agora: number = Date.now(),
  janelaMs: number = JANELA_DO_AVISO_MS
): DecisaoDoAtraso => {
  const t = instanteDoGestaoClick(modificadoEm);
  if (t === null) return "sem_data";
  const quando = t + atrasoMs;
  if (agora < quando) return "aguardar";
  if (agora - quando > janelaMs) return "tarde";
  return "enviar";
};

/**
 * Celular brasileiro do cadastro do GestãoClick → "55DD9XXXXXXXX", ou null.
 * Só CELULAR: fixo não tem WhatsApp na imensa maioria, e criar contato com ele
 * seria um template pago para um número que não recebe.
 */
export const celularParaContato = (tel: unknown): string | null => {
  let d = String(tel ?? "").replace(/\D/g, "");
  if (d.length === 13 && d.startsWith("55")) d = d.slice(2);
  if (d.length !== 11) return null;
  if (d[0] === "0" || d[1] === "0" || d[2] !== "9") return null;
  return `55${d}`;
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
