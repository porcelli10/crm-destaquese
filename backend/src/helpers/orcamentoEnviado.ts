import { falaDeAceite, falaDeRecusa } from "./decisaoDoCliente";

/**
 * Regras do painel de ORÇAMENTOS (2026-11-23): o orçamento enviado pelo
 * Kanban, e o que aconteceu com ele depois.
 *
 * "Orçamento enviado" é o card entrar numa coluna de orçamento. Não há campo
 * no banco que marque isso; a coluna é reconhecida pelo NOME, como a
 * "Agendado" e a "Suporte". Medido em 2026-11-23: "Recuperar orçamento" (2.843
 * cards, 29 empresas), "Orçamento enviado" (1.404, 30 empresas), e variações
 * próprias ("Orçamento Enviado Whatsapp - Canoas", "Orçamento/Em aprovação",
 * "ORÇAMENTO PÓS VISITA").
 *
 * Ficam de fora as colunas de ANTES do envio ("AGUARDANDO ORÇAMENTO",
 * "Orçamento/Em avaliação Aparelho em loja") e as de DEPOIS ("lixeira de
 * orçamentos enviados e o cliente não quer fazer", que é perda). Coluna com
 * papel declarado de outra coisa (fechado, perdido, agendado, não compareceu)
 * também: o papel vence o nome, como no resto dos relatórios.
 */

export const normalizarNome = (nome: unknown): string =>
  String(nome ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

const PAPEIS_QUE_NAO_SAO_ORCAMENTO = new Set(["closed", "lost", "scheduled", "no_show"]);

const ANTES_OU_DEPOIS_DO_ENVIO = /\b(aguardando|avaliacao|avaliar|lixeira|perdid[oa]s?|recusad[oa]s?|fazer orcamento)\b/;

export const ehColunaDeOrcamento = (nome: unknown, papel?: string | null): boolean => {
  // A coluna marcada em Editar coluna › "Esta coluna significa: Orçamento
  // enviado" — é como a IBTECH, cujo orçamento espera em "3 - AGUARDANDO
  // CLIENTE", entra no painel.
  if (papel === "quote") return true;
  if (papel && PAPEIS_QUE_NAO_SAO_ORCAMENTO.has(papel)) return false;
  const n = normalizarNome(nome);
  if (!n.includes("orcamento")) return false;
  return !ANTES_OU_DEPOIS_DO_ENVIO.test(n);
};

/**
 * Coluna de PERDA: o papel 'lost' ou, sem papel, o nome. "Compareceu/Não
 * fechou" e "lixeira de orçamentos" são o cliente dizendo não.
 */
const NOME_DE_PERDA = /\b(perdid[oa]s?|lixeira|recusad[oa]s?|desist\w*|nao fechou|sem interesse)\b/;

export const ehColunaDePerda = (nome: unknown, papel?: string | null): boolean => {
  if (papel === "lost") return true;
  if (papel) return false;
  return NOME_DE_PERDA.test(normalizarNome(nome));
};

/**
 * Coluna de APROVAÇÃO além das de fechamento: "4 - APROVADO/ EM EXECUÇÃO"
 * (IBTECH) é o cliente dizendo sim antes de o serviço terminar. "aprovação"
 * (a espera) não conta — só "aprovado".
 */
export const ehColunaDeAprovacao = (nome: unknown, papel?: string | null): boolean => {
  if (papel === "closed") return true;
  if (papel) return false;
  return /\baprovad[oa]s?\b/.test(normalizarNome(nome));
};

export type SituacaoDoOrcamento = "aprovado" | "recusado" | "respondeu" | "sem_retorno";
export type FonteDaDecisao = "manual" | "coluna" | "motivo" | "conversa";

export interface SinaisDoOrcamento {
  enviadoEm: Date;
  /** marcado à mão no painel (botão Aprovado/Recusado) DEPOIS do envio */
  decisaoManual?: "aprovado" | "recusado" | null;
  decisaoManualEm?: Date | null;
  /** primeira entrada numa coluna de fechamento DEPOIS do envio */
  aprovadoEm?: Date | null;
  /** primeira entrada numa coluna de perda DEPOIS do envio */
  perdidoEm?: Date | null;
  /** motivo de finalização dado DEPOIS do envio */
  motivoResultado?: "ganho" | "perda" | "neutro" | null;
  /** mensagens do CLIENTE depois do envio, em ordem cronológica */
  respostas: { body: string | null; createdAt: Date }[];
}

export interface ResultadoDoOrcamento {
  situacao: SituacaoDoOrcamento;
  fonte: FonteDaDecisao | null;
  decididoEm: Date | null;
}

/**
 * A ordem de confiança: o que a EQUIPE registrou (coluna, motivo) vence o que
 * se lê na conversa. Entre coluna de fechamento e de perda vale a MAIS
 * RECENTE — o card que foi para "Perdido" e voltou para "Fechado" fechou. Na
 * conversa vale a última frase de decisão: "não vou fazer" seguido de "pode
 * fazer sim" é aprovação.
 *
 * O regex da conversa é o MESMO da guarda do funil de recuperação
 * (`decisaoDoCliente`), e erra para o lado barato: frase de aceite rara fica
 * como "respondeu", nunca vira aprovação inventada.
 */
export const classificarOrcamento = (s: SinaisDoOrcamento): ResultadoDoOrcamento => {
  // Uma pessoa disse com todas as letras: vence qualquer dedução.
  if (s.decisaoManual === "aprovado" || s.decisaoManual === "recusado") {
    return {
      situacao: s.decisaoManual,
      fonte: "manual",
      decididoEm: s.decisaoManualEm ? new Date(s.decisaoManualEm) : null
    };
  }
  const ap = s.aprovadoEm ? new Date(s.aprovadoEm) : null;
  const pe = s.perdidoEm ? new Date(s.perdidoEm) : null;
  if (ap || pe) {
    if (ap && (!pe || ap.getTime() >= pe.getTime())) {
      return { situacao: "aprovado", fonte: "coluna", decididoEm: ap };
    }
    return { situacao: "recusado", fonte: "coluna", decididoEm: pe };
  }

  if (s.motivoResultado === "ganho") return { situacao: "aprovado", fonte: "motivo", decididoEm: null };
  if (s.motivoResultado === "perda") return { situacao: "recusado", fonte: "motivo", decididoEm: null };

  let decisao: ResultadoDoOrcamento | null = null;
  for (const r of s.respostas) {
    if (falaDeRecusa(r.body)) {
      decisao = { situacao: "recusado", fonte: "conversa", decididoEm: new Date(r.createdAt) };
    } else if (falaDeAceite(r.body)) {
      decisao = { situacao: "aprovado", fonte: "conversa", decididoEm: new Date(r.createdAt) };
    }
  }
  if (decisao) return decisao;

  if (s.respostas.length > 0) return { situacao: "respondeu", fonte: null, decididoEm: null };
  return { situacao: "sem_retorno", fonte: null, decididoEm: null };
};

/** Faixa de idade de quem está sem retorno, pelo tempo desde o envio. */
export type FaixaDeEspera = "ate1d" | "de1a3d" | "de3a7d" | "mais7d";

export const faixaDeEspera = (enviadoEm: Date, agora: number = Date.now()): FaixaDeEspera => {
  const dias = (agora - new Date(enviadoEm).getTime()) / 86400000;
  if (dias < 1) return "ate1d";
  if (dias < 3) return "de1a3d";
  if (dias < 7) return "de3a7d";
  return "mais7d";
};

export const mediana = (valores: number[]): number | null => {
  if (!valores.length) return null;
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
};
