import Setting from "../../models/Setting";
import { diaCivil } from "../../helpers/periodoDoRelatorio";
import { NOMES_DAS_VARIAVEIS } from "./valoresDaOs";

/**
 * Régua de lembretes da O.S. (2026-11-30, pedido da Rapha Tech: "a gente envia
 * o orçamento, passa meses e eles não retiram o equipamento e não dão retorno").
 *
 * Três regras, todas DESLIGADAS por padrão e ligadas por empresa:
 *
 * - **Orçamento sem resposta:** a O.S. está em "Orçamento enviado" há N dias
 *   corridos (padrão 7 e 15) e depois a cada X dias (padrão 7), até mudar de
 *   status. Mudou de status, a contagem zera.
 * - **Pronto sem retirada:** a O.S. está "Concluída" (pronta) e o cliente não
 *   retirou (`retiradoEm` vazio): um lembrete a cada X dias (padrão 7), com a
 *   data limite.
 * - **Abandono:** N dias (padrão 90) pronta sem retirada → marca `abandonadoEm`
 *   e cria uma tarefa para a oficina. Os lembretes de retirada param aí.
 *
 * ## Só daqui pra frente (`ativadoEm`)
 *
 * Ligar a régua não pode disparar mensagem para o passivo inteiro: a Rapha Tech
 * tem 100 O.S. migradas do InforOS em "Orçamento" e 513 "Concluídas" com dados
 * de outro sistema. Só entra a O.S. que chegou ao status DEPOIS de a régua ser
 * ligada (carimbo gravado na primeira vez que alguma regra é ligada).
 *
 * ## A contagem não "recupera" atraso
 *
 * `lembretesEnviados` guarda quantas casas da régua já passaram. Se o job ficou
 * parado e duas casas venceram, sai UM lembrete e a contagem pula para a casa
 * atual — o cliente não recebe dois no mesmo dia.
 */
export const LEMBRETES_OS_KEY = "osLembretes";

export interface TemplateDoLembrete {
  name: string;
  languageCode: string;
  /** Nomes das variáveis da O.S., na ordem das posições {{1}}, {{2}}… */
  variables: string[];
}

export interface RegraDoOrcamento {
  enabled: boolean;
  /** Dias corridos desde a entrada em "Orçamento enviado" (ex.: [7, 15]). */
  dias: number[];
  /** Depois da última casa, repete a cada X dias. 0 = não repete. */
  repetirCadaDias: number;
  /** Texto livre, para quando a janela de 24h está aberta. */
  texto: string;
  /** Template aprovado, para a janela fechada. Sem ele, só sai com janela aberta. */
  template: TemplateDoLembrete | null;
}

export interface RegraDaRetirada {
  enabled: boolean;
  cadaDias: number;
  texto: string;
  template: TemplateDoLembrete | null;
}

export interface RegraDoAbandono {
  enabled: boolean;
  dias: number;
}

/**
 * Alertas para a EQUIPE (não para o cliente). Viram tarefa no CRM, que avisa o
 * responsável ao vivo e fica na aba Tarefas.
 */
export interface RegrasDaEquipe {
  /** Aprovar a O.S. exige previsão de entrega num dia útil (a data vira o prazo). */
  exigirPrazoAoAprovar: boolean;
  /** No dia útil anterior ao prazo, O.S. ainda não concluída vira tarefa do técnico. */
  alertaVespera: boolean;
  /** O.S. aberta/em avaliação há mais de N dias úteis sem orçamento vira tarefa. */
  alertaOrcamentoAtrasado: boolean;
  diasUteisOrcamento: number;
  /**
   * O.S. nova pela TELA só salva com telefone, equipamento, defeito e ao menos
   * uma foto de entrada (o registro de como o aparelho chegou). A O.S. aberta
   * pelo agente ou pela automação não passa por aqui.
   */
  exigirEntradaCompleta: boolean;
  /** Entrega só com todos os acessórios conferidos e uma 2ª pessoa (`entregaDaOs`). */
  exigirConferenciaNaEntrega: boolean;
  /** O aviso de status ao cliente leva as fotos do reparo ainda não mandadas. */
  fotosNoAviso: boolean;
  /** Cliente com outro equipamento em serviço: o "pronto" espera o último ficar pronto. */
  avisarProntoQuandoTodos: boolean;
  /**
   * A previsão de entrega vira compromisso de DIA INTEIRO na agenda Google da
   * empresa (a mesma da tela de Agendamentos), e acompanha a O.S.: data nova
   * move o evento, O.S. encerrada ou sem previsão apaga. Sem agenda conectada,
   * não faz nada. Ver `agendaDaPrevisao.ts`.
   */
  agendaDaPrevisao: boolean;
  /** Início do compromisso de 1 hora no dia da previsão ("HH:MM", fuso da agenda). */
  agendaHora: string;
}

export interface LembretesConfig {
  orcamento: RegraDoOrcamento;
  retirada: RegraDaRetirada;
  abandono: RegraDoAbandono;
  equipe: RegrasDaEquipe;
  /** ISO. Gravado na primeira vez que alguma regra é ligada. */
  ativadoEm: string | null;
}

export const TEXTO_PADRAO_ORCAMENTO =
  "Olá, {{primeiro_nome}}! O orçamento da sua O.S. {{numero}} ({{equipamento}}) ficou em {{total}} e está aguardando a sua aprovação. " +
  "Podemos seguir com o serviço? Se preferir, é só responder por aqui.";

export const TEXTO_PADRAO_RETIRADA =
  "Olá, {{primeiro_nome}}! O equipamento da sua O.S. {{numero}} ({{equipamento}}) está pronto e aguardando retirada. " +
  "Prazo para retirar: {{retirada_ate}}. Qualquer dúvida, é só responder por aqui.";

export const LEMBRETES_PADRAO: LembretesConfig = {
  orcamento: {
    enabled: false,
    dias: [7, 15],
    repetirCadaDias: 7,
    texto: TEXTO_PADRAO_ORCAMENTO,
    template: null
  },
  retirada: {
    enabled: false,
    cadaDias: 7,
    texto: TEXTO_PADRAO_RETIRADA,
    template: null
  },
  abandono: { enabled: false, dias: 90 },
  equipe: {
    exigirPrazoAoAprovar: false,
    alertaVespera: false,
    alertaOrcamentoAtrasado: false,
    diasUteisOrcamento: 2,
    exigirEntradaCompleta: false,
    exigirConferenciaNaEntrega: false,
    fotosNoAviso: false,
    avisarProntoQuandoTodos: false,
    agendaDaPrevisao: false,
    agendaHora: "09:00"
  },
  ativadoEm: null
};

const DIA_MAX = 365;

const inteiroEntre = (valor: unknown, min: number, max: number, padrao: number): number => {
  const n = Number(valor);
  return Number.isFinite(n) && n >= min && n <= max ? Math.floor(n) : padrao;
};

/** "9:5" / "09:05" → "09:05"; fora de 00:00–22:59 (o fim, +1h, passaria do dia) → null. */
export const horaValida = (valor: unknown): string | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(valor ?? "").trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h > 22 || min > 59) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
};

const textoOu = (valor: unknown, padrao: string): string =>
  typeof valor === "string" && valor.trim() ? valor : padrao;

export const parseTemplateDoLembrete = (raw: any): TemplateDoLembrete | null => {
  if (!raw || typeof raw !== "object") return null;
  const name = typeof raw.name === "string" ? raw.name.trim() : "";
  if (!name) return null;
  const languageCode =
    typeof raw.languageCode === "string" && raw.languageCode.trim()
      ? raw.languageCode.trim()
      : "pt_BR";
  // Variável desconhecida sairia vazia, e parâmetro vazio faz a Meta recusar.
  const variables = Array.isArray(raw.variables)
    ? raw.variables
        .map((v: unknown) => String(v ?? "").trim())
        .filter((v: string) => NOMES_DAS_VARIAVEIS.includes(v))
    : [];
  return { name, languageCode, variables };
};

/** Sempre devolve a config completa: o gravado por cima do padrão, normalizado. */
export const parseLembretesConfig = (raw?: string | null): LembretesConfig => {
  let s: any = {};
  try {
    const parsed = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) s = parsed;
  } catch {
    s = {};
  }
  const o = s.orcamento && typeof s.orcamento === "object" ? s.orcamento : {};
  const r = s.retirada && typeof s.retirada === "object" ? s.retirada : {};
  const a = s.abandono && typeof s.abandono === "object" ? s.abandono : {};
  const eq = s.equipe && typeof s.equipe === "object" ? s.equipe : {};
  const P = LEMBRETES_PADRAO;

  const diasBrutos: number[] = Array.isArray(o.dias)
    ? o.dias.map(Number).filter((d: number) => Number.isFinite(d) && d >= 1 && d <= DIA_MAX)
    : P.orcamento.dias;
  const dias = Array.from(new Set(diasBrutos.map(d => Math.floor(d)))).sort((x, y) => x - y).slice(0, 6);

  const ativadoEm =
    typeof s.ativadoEm === "string" && !Number.isNaN(Date.parse(s.ativadoEm)) ? s.ativadoEm : null;

  return {
    orcamento: {
      enabled: o.enabled === true && dias.length > 0,
      dias: dias.length ? dias : P.orcamento.dias,
      repetirCadaDias: inteiroEntre(o.repetirCadaDias, 0, 60, P.orcamento.repetirCadaDias),
      texto: textoOu(o.texto, P.orcamento.texto),
      template: parseTemplateDoLembrete(o.template)
    },
    retirada: {
      enabled: r.enabled === true,
      cadaDias: inteiroEntre(r.cadaDias, 1, 60, P.retirada.cadaDias),
      texto: textoOu(r.texto, P.retirada.texto),
      template: parseTemplateDoLembrete(r.template)
    },
    abandono: {
      enabled: a.enabled === true,
      dias: inteiroEntre(a.dias, 15, DIA_MAX, P.abandono.dias)
    },
    equipe: {
      exigirPrazoAoAprovar: eq.exigirPrazoAoAprovar === true,
      alertaVespera: eq.alertaVespera === true,
      alertaOrcamentoAtrasado: eq.alertaOrcamentoAtrasado === true,
      diasUteisOrcamento: inteiroEntre(eq.diasUteisOrcamento, 1, 30, P.equipe.diasUteisOrcamento),
      exigirEntradaCompleta: eq.exigirEntradaCompleta === true,
      exigirConferenciaNaEntrega: eq.exigirConferenciaNaEntrega === true,
      fotosNoAviso: eq.fotosNoAviso === true,
      avisarProntoQuandoTodos: eq.avisarProntoQuandoTodos === true,
      agendaDaPrevisao: eq.agendaDaPrevisao === true,
      agendaHora: horaValida(eq.agendaHora) || P.equipe.agendaHora
    },
    ativadoEm
  };
};

export const algumaRegraLigada = (c: LembretesConfig): boolean =>
  c.orcamento.enabled ||
  c.retirada.enabled ||
  c.abandono.enabled ||
  c.equipe.alertaVespera ||
  c.equipe.alertaOrcamentoAtrasado ||
  c.equipe.exigirPrazoAoAprovar;

const UM_DIA = 24 * 60 * 60 * 1000;

/** Dias corridos (civis, fuso do Brasil) entre um instante e agora. */
export const diasCorridos = (desde: Date | string | null | undefined, agora: number): number | null => {
  if (!desde) return null;
  const t = new Date(desde).getTime();
  if (Number.isNaN(t)) return null;
  const a = Date.parse(`${diaCivil(t)}T00:00:00Z`);
  const b = Date.parse(`${diaCivil(agora)}T00:00:00Z`);
  return Math.round((b - a) / UM_DIA);
};

/**
 * Quantas casas da régua do orçamento já venceram com `dias` corridos.
 * [7, 15] repetindo a cada 7: dia 6 → 0, dia 7 → 1, dia 15 → 2, dia 22 → 3…
 */
export const casasDoOrcamento = (dias: number, regra: Pick<RegraDoOrcamento, "dias" | "repetirCadaDias">): number => {
  const fixas = regra.dias.filter(d => d <= dias).length;
  const ultima = regra.dias[regra.dias.length - 1];
  if (!regra.repetirCadaDias || ultima === undefined || dias <= ultima) return fixas;
  return fixas + Math.floor((dias - ultima) / regra.repetirCadaDias);
};

/**
 * Quantas casas da régua de retirada já venceram: uma a cada `cadaDias`, só
 * ANTES do abandono (no dia do abandono a O.S. sai da régua).
 */
export const casasDaRetirada = (dias: number, cadaDias: number, abandonoDias: number | null): number => {
  const limite = abandonoDias ? Math.min(dias, abandonoDias - 1) : dias;
  return limite > 0 ? Math.floor(limite / cadaDias) : 0;
};

/** Quando a O.S. entrou (pela última vez) num status, pelo histórico. */
export const entradaNoStatus = (statusHistory: string | null | undefined, status: string): Date | null => {
  let hist: any[] = [];
  try {
    hist = statusHistory ? JSON.parse(statusHistory) : [];
  } catch {
    hist = [];
  }
  if (!Array.isArray(hist)) return null;
  for (let i = hist.length - 1; i >= 0; i -= 1) {
    if (hist[i]?.status === status && hist[i]?.at) {
      const d = new Date(hist[i].at);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  return null;
};

/** Dia útil (seg–sex) no fuso do Brasil. Os lembretes ao cliente só saem nele. */
export const ehDiaUtil = (agora: number): boolean => {
  const dia = new Date(`${diaCivil(agora)}T12:00:00Z`).getUTCDay();
  return dia >= 1 && dia <= 5;
};

const diaDaSemana = (dia: string): number => new Date(`${dia}T12:00:00Z`).getUTCDay();

const somarDia = (dia: string, n: number): string => {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** O próximo dia útil DEPOIS de hoje (sexta → segunda), em "YYYY-MM-DD". */
export const proximoDiaUtil = (agora: number): string => {
  let dia = somarDia(diaCivil(agora), 1);
  while ([0, 6].includes(diaDaSemana(dia))) dia = somarDia(dia, 1);
  return dia;
};

/**
 * Dias úteis INTEIROS desde um instante: de segunda a sexta, sem contar o dia
 * de início. Aberta na segunda, na quarta conta 2.
 */
export const diasUteisDesde = (desde: Date | string | null | undefined, agora: number): number | null => {
  if (!desde) return null;
  const t = new Date(desde).getTime();
  if (Number.isNaN(t)) return null;
  let dia = diaCivil(t);
  const hoje = diaCivil(agora);
  let n = 0;
  // Teto de segurança: O.S. de anos atrás não pode virar laço comprido.
  for (let i = 0; i < 400 && dia < hoje; i += 1) {
    dia = somarDia(dia, 1);
    if (![0, 6].includes(diaDaSemana(dia))) n += 1;
  }
  return n;
};

/** A previsão (DATE gravado à meia-noite UTC) como "YYYY-MM-DD". */
export const diaDaPrevisao = (previsao: Date | string | null | undefined): string | null => {
  if (!previsao) return null;
  const d = new Date(previsao);
  return Number.isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};

export const ehDiaUtilCivil = (dia: string): boolean => ![0, 6].includes(diaDaSemana(dia));

export interface OsParaAlerta {
  status: string;
  deliveryForecast?: Date | string | null;
  openedAt?: Date | string | null;
  createdAt?: Date | string | null;
  alertaPrazoPara?: string | null;
  alertaOrcamentoEm?: Date | string | null;
}

export type AlertaDaEquipe = { tipo: "vespera"; prazo: string } | { tipo: "orcamento_atrasado"; diasUteis: number };

/**
 * Que alertas de equipe uma O.S. dispara hoje. Pura.
 *
 * - Véspera: O.S. em andamento (nem concluída nem encerrada) com prazo no
 *   PRÓXIMO dia útil, ainda sem alerta para esse prazo (prazo remarcado alerta
 *   de novo).
 * - Orçamento atrasado: aberta/em avaliação há mais de N dias úteis, uma vez só.
 *   Só O.S. aberta depois de a régua ser ligada (o passivo não vira tarefa).
 */
export const alertasDaEquipe = (os: OsParaAlerta, config: LembretesConfig, agora: number): AlertaDaEquipe[] => {
  const alertas: AlertaDaEquipe[] = [];
  const ativado = config.ativadoEm ? Date.parse(config.ativadoEm) : null;
  if (!ativado) return alertas;
  const encerrada = ["concluido", "reprovado", "sem_reparo"].includes(os.status);

  if (config.equipe.alertaVespera && !encerrada) {
    const prazo = diaDaPrevisao(os.deliveryForecast);
    if (prazo && prazo === proximoDiaUtil(agora) && os.alertaPrazoPara !== prazo) {
      alertas.push({ tipo: "vespera", prazo });
    }
  }

  if (config.equipe.alertaOrcamentoAtrasado && ["aberto", "avaliacao"].includes(os.status) && !os.alertaOrcamentoEm) {
    const entrada = os.openedAt || os.createdAt;
    if (entrada && new Date(entrada).getTime() >= ativado) {
      const uteis = diasUteisDesde(entrada, agora) as number;
      if (uteis > config.equipe.diasUteisOrcamento) alertas.push({ tipo: "orcamento_atrasado", diasUteis: uteis });
    }
  }
  return alertas;
};

/** O que falta para a entrada da O.S. estar completa (vazio = completa). Pura. */
export const faltasNaEntrada = (dados: any): string[] => {
  const faltas: string[] = [];
  const texto = (v: any) => String(v ?? "").trim();
  if (texto(dados?.customerPhone).replace(/\D/g, "").length < 10) faltas.push("telefone do cliente");
  if (!texto(dados?.brand) && !texto(dados?.model)) faltas.push("marca ou modelo do equipamento");
  if (!texto(dados?.reportedIssue)) faltas.push("defeito relatado");
  let fotos: any[] = [];
  try {
    fotos = typeof dados?.entryPhotos === "string" ? JSON.parse(dados.entryPhotos) : dados?.entryPhotos || [];
  } catch {
    fotos = [];
  }
  if (!Array.isArray(fotos) || !fotos.length) faltas.push("fotos de entrada");
  return faltas;
};

export type Decisao =
  | { acao: "lembrar"; casas: number; dias: number }
  | { acao: "abandonar"; dias: number }
  | { acao: "nada"; motivo: string };

export interface OsParaLembrete {
  status: string;
  statusHistory?: string | null;
  closedAt?: Date | string | null;
  retiradoEm?: Date | string | null;
  abandonadoEm?: Date | string | null;
  lembretesEnviados?: number | null;
  totalValue?: number | string | null;
}

/**
 * O que fazer com UMA O.S. hoje. Pura: o serviço só executa.
 */
export const decidirLembrete = (os: OsParaLembrete, config: LembretesConfig, agora: number): Decisao => {
  const ativado = config.ativadoEm ? Date.parse(config.ativadoEm) : null;
  if (!ativado) return { acao: "nada", motivo: "régua nunca ligada" };
  const enviados = Number(os.lembretesEnviados) || 0;

  if (os.status === "orcamento") {
    if (!config.orcamento.enabled) return { acao: "nada", motivo: "orçamento desligado" };
    const entrada = entradaNoStatus(os.statusHistory, "orcamento");
    if (!entrada) return { acao: "nada", motivo: "sem data de entrada no orçamento" };
    if (entrada.getTime() < ativado) return { acao: "nada", motivo: "orçamento anterior à régua" };
    // Sem valor lançado o lembrete diria "ficou em R$ 0,00": espera o valor.
    if (!(Number(os.totalValue) > 0)) return { acao: "nada", motivo: "orçamento sem valor" };
    const dias = diasCorridos(entrada, agora) as number;
    const casas = casasDoOrcamento(dias, config.orcamento);
    return casas > enviados ? { acao: "lembrar", casas, dias } : { acao: "nada", motivo: "nenhuma casa nova" };
  }

  if (os.status === "concluido") {
    if (os.retiradoEm) return { acao: "nada", motivo: "já retirado" };
    if (os.abandonadoEm) return { acao: "nada", motivo: "já abandonado" };
    if (!os.closedAt) return { acao: "nada", motivo: "sem data de conclusão" };
    if (new Date(os.closedAt).getTime() < ativado) return { acao: "nada", motivo: "concluída antes da régua" };
    const dias = diasCorridos(os.closedAt, agora) as number;
    if (config.abandono.enabled && dias >= config.abandono.dias) return { acao: "abandonar", dias };
    if (!config.retirada.enabled) return { acao: "nada", motivo: "retirada desligada" };
    const casas = casasDaRetirada(
      dias,
      config.retirada.cadaDias,
      config.abandono.enabled ? config.abandono.dias : null
    );
    return casas > enviados ? { acao: "lembrar", casas, dias } : { acao: "nada", motivo: "nenhuma casa nova" };
  }

  return { acao: "nada", motivo: `status ${os.status} fora da régua` };
};

export const ShowLembretesService = async (companyId: number): Promise<LembretesConfig> => {
  const setting = await Setting.findOne({ where: { companyId, key: LEMBRETES_OS_KEY } });
  return parseLembretesConfig(setting?.value);
};

export const UpdateLembretesService = async (companyId: number, input: any): Promise<LembretesConfig> => {
  const atual = await ShowLembretesService(companyId);
  const config = parseLembretesConfig(JSON.stringify({ ...(input || {}), ativadoEm: atual.ativadoEm }));
  // O carimbo nasce na primeira vez que alguma regra é ligada e não muda mais:
  // desligar e religar não pode reabrir o passivo.
  if (!config.ativadoEm && algumaRegraLigada(config)) config.ativadoEm = new Date().toISOString();
  const value = JSON.stringify(config);
  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: LEMBRETES_OS_KEY },
    defaults: { companyId, key: LEMBRETES_OS_KEY, value } as any
  });
  await setting.update({ value });
  return config;
};
