import { diaCivil } from "./periodoDoRelatorio";
import { diasAtePrevisao } from "./painelTvDaOs";

/**
 * "Painel da semana" do Modo TV das O.S. (2026-11-30, pedido da Rapha Tech) —
 * regras puras, sem banco.
 *
 * A grade do Modo TV responde "o que está na bancada agora". A semana responde
 * outra pergunta, a de quem planeja o dia: "o que tem de sair em cada dia útil
 * daqui pra frente, e o que está escorregando". São duas partes:
 *
 * - **Semana:** os próximos 5 dias úteis (seg–sex) a partir de hoje — no
 *   sábado e no domingo, a partir da segunda —, cada um com as O.S. em
 *   andamento cujo prazo cai nele. O que já venceu vai para "Atrasadas".
 * - **Alertas:** cinco listas curtas do que precisa de alguém (orçamento que
 *   não sai, cliente que não aprova, entrega de hoje/amanhã, aparelho pronto
 *   que ninguém buscou e o que está perto de virar abandono).
 *
 * ## Tudo em DIA CIVIL do Brasil
 *
 * Mesma regra do `painelTvDaOs`: o container roda em UTC, e às 21h no Brasil o
 * relógio do processo já está no dia seguinte. Toda comparação aqui é entre
 * dias civis (`diaCivil`), e o dia da semana sai desse dia civil, não do
 * instante.
 */

const UM_DIA = 24 * 60 * 60 * 1000;

const NOMES_DOS_DIAS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];

/** Quantos dias úteis a TV mostra. */
export const DIAS_DA_SEMANA_NA_TV = 5;

/** Orçamento que não saiu em mais que isso (dias úteis) vira alerta. */
export const DIAS_UTEIS_PARA_ORCAR = 2;

/** Pronta sem retirada há tanto tempo já está "perto dos 90 dias". */
export const DIAS_PERTO_DO_ABANDONO = 75;

/** Itens por alerta: a TV mostra poucos, a contagem diz o total. */
export const ITENS_POR_ALERTA = 8;

const STATUS_SEM_ORCAMENTO = ["aberto", "avaliacao"];

/** Meio-dia UTC do dia: longe das duas viradas, o dia da semana não escorrega. */
const instanteDoDia = (dia: string): number => Date.parse(`${dia}T12:00:00Z`);

const somarDias = (dia: string, n: number): string =>
  new Date(instanteDoDia(dia) + n * UM_DIA).toISOString().slice(0, 10);

const diaDaSemana = (dia: string): number => new Date(instanteDoDia(dia)).getUTCDay();

export const ehDiaUtilCivil = (dia: string): boolean => {
  const d = diaDaSemana(dia);
  return d >= 1 && d <= 5;
};

/** "Seg 07/12". */
export const rotuloDoDia = (dia: string): string =>
  `${NOMES_DOS_DIAS[diaDaSemana(dia)]} ${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

/** Os próximos N dias úteis a partir de hoje (hoje entra se for dia útil). */
export const diasDaSemanaNaTv = (
  agora: number,
  quantos: number = DIAS_DA_SEMANA_NA_TV
): string[] => {
  const dias: string[] = [];
  let dia = diaCivil(agora);
  while (dias.length < quantos) {
    if (ehDiaUtilCivil(dia)) dias.push(dia);
    dia = somarDias(dia, 1);
  }
  return dias;
};

/**
 * Dias úteis que já passaram desde um instante: conta os dias seg–sex DEPOIS
 * do dia de `desde`, até hoje inclusive. Aberta na sexta, na terça conta 2
 * (seg e ter) — o fim de semana não pesa contra a bancada.
 */
export const diasUteisDesde = (desde: any, agora: number): number | null => {
  if (desde === null || desde === undefined || desde === "") return null;
  const t = new Date(desde).getTime();
  if (Number.isNaN(t)) return null;
  const hoje = diaCivil(agora);
  let dia = diaCivil(t);
  let uteis = 0;
  // Teto de segurança: uma O.S. de anos atrás não precisa de laço de anos.
  for (let i = 0; dia < hoje && i < 3660; i += 1) {
    dia = somarDias(dia, 1);
    if (ehDiaUtilCivil(dia)) uteis += 1;
  }
  return uteis;
};

/** Dias corridos (civis) desde um instante — a mesma conta do `diasCorridos` da régua. */
export const diasCivisDesde = (desde: any, agora: number): number | null => {
  if (desde === null || desde === undefined || desde === "") return null;
  const t = new Date(desde).getTime();
  if (Number.isNaN(t)) return null;
  return Math.round(
    (Date.parse(`${diaCivil(agora)}T00:00:00Z`) - Date.parse(`${diaCivil(t)}T00:00:00Z`)) / UM_DIA
  );
};

export interface DiaDaSemanaNaTv<T> {
  dia: string;
  rotulo: string;
  ordens: T[];
}

/**
 * Distribui os cartões (já no formato da TV, com `prazo` YYYY-MM-DD) pelos
 * dias úteis. Prazo num sábado/domingo dentro da janela cai no PRÓXIMO dia
 * útil mostrado — senão a O.S. sumiria da tela; o cartão continua com o
 * `prazo` verdadeiro para a TV dizer qual é. Prazo depois do último dia fica
 * fora (é assunto da semana que vem); sem prazo, também.
 */
export const montarSemana = <T extends { prazo: string | null }>(
  cartoes: T[],
  agora: number
): { semana: DiaDaSemanaNaTv<T>[]; atrasadas: T[] } => {
  const hoje = diaCivil(agora);
  const dias = diasDaSemanaNaTv(agora);
  const semana = dias.map(dia => ({ dia, rotulo: rotuloDoDia(dia), ordens: [] as T[] }));
  const atrasadas: T[] = [];

  cartoes.forEach(c => {
    if (!c.prazo) return;
    if (c.prazo < hoje) {
      atrasadas.push(c);
      return;
    }
    const coluna = semana.find(d => d.dia >= c.prazo!);
    if (coluna) coluna.ordens.push(c);
  });

  // Atrasadas: a mais antiga primeiro — é a que está há mais tempo devendo.
  atrasadas.sort((a, b) => String(a.prazo).localeCompare(String(b.prazo)));
  return { semana, atrasadas };
};

export interface OsParaAlerta {
  numero: number | null;
  equipamento: string;
  status: string;
  /** Abertura da O.S. (`openedAt`, ou `createdAt` quando não há). */
  abertaEm?: any;
  /** Quando entrou em "Orçamento enviado" (histórico; na falta, `updatedAt`). */
  entradaNoOrcamento?: any;
  deliveryForecast?: any;
  closedAt?: any;
  retiradoEm?: any;
  abandonadoEm?: any;
}

export interface ItemDoAlerta {
  numero: number | null;
  equipamento: string;
  dias: number;
}

export interface Alerta {
  total: number;
  itens: ItemDoAlerta[];
}

export interface AlertasDaTv {
  /** Aberta/em avaliação há mais de 2 dias úteis (`dias` = dias ÚTEIS). */
  orcamentoAtrasado: Alerta;
  /** Orçamento enviado esperando o cliente (`dias` corridos no status). */
  aguardandoAprovacao: Alerta;
  /** Em andamento com prazo hoje (`dias` 0) ou amanhã (1). */
  entregasHojeAmanha: Alerta;
  /** Concluída, não retirada nem abandonada (`dias` corridos desde a conclusão). */
  prontasSemRetirada: Alerta;
  /** As prontas sem retirada há 75 dias ou mais. */
  perto90: Alerta;
}

type Linha = ItemDoAlerta & { status?: string };

const alerta = (linhas: Linha[], maiorPrimeiro = true): Alerta => {
  const ordenadas = [...linhas].sort(
    (a, b) =>
      (maiorPrimeiro ? b.dias - a.dias : a.dias - b.dias) ||
      (Number(a.numero) || 0) - (Number(b.numero) || 0)
  );
  return {
    total: ordenadas.length,
    itens: ordenadas
      .slice(0, ITENS_POR_ALERTA)
      .map(({ numero, equipamento, dias }) => ({ numero, equipamento, dias }))
  };
};

const item = (os: OsParaAlerta, dias: number): Linha => ({
  numero: os.numero,
  equipamento: os.equipamento,
  dias
});

/**
 * Os cinco alertas.
 *
 * `emAndamento` são as O.S. fora de `STATUS_QUE_ENCERRAM`; `concluidas`, as em
 * "Concluído" (o filtro de retirada/abandono/régua é refeito aqui, para a
 * regra morar num lugar só).
 *
 * **Pronta sem retirada só conta da régua de lembretes em diante**
 * (`ativadoEm`): antes dela ninguém marcava "Cliente retirou", e a O.S.
 * concluída antiga — 513 migradas do InforOS na Rapha Tech — apareceria como
 * "não retirada" para sempre. Régua nunca ligada = lista vazia.
 */
export const alertasDaTv = (
  emAndamento: OsParaAlerta[],
  concluidas: OsParaAlerta[],
  ativadoEm: string | null,
  agora: number
): AlertasDaTv => {
  const orcamentoAtrasado: Linha[] = [];
  const aguardandoAprovacao: Linha[] = [];
  const entregasHojeAmanha: Linha[] = [];

  emAndamento.forEach(os => {
    if (STATUS_SEM_ORCAMENTO.includes(os.status)) {
      const uteis = diasUteisDesde(os.abertaEm, agora);
      if (uteis !== null && uteis > DIAS_UTEIS_PARA_ORCAR) orcamentoAtrasado.push(item(os, uteis));
    }
    if (os.status === "orcamento") {
      const dias = diasCivisDesde(os.entradaNoOrcamento, agora);
      aguardandoAprovacao.push(item(os, dias === null ? 0 : dias));
    }
    const prazo = diasAtePrevisao(os.deliveryForecast, agora);
    if (prazo === 0 || prazo === 1) entregasHojeAmanha.push(item(os, prazo));
  });

  const desde = ativadoEm ? Date.parse(ativadoEm) : NaN;
  const prontas: Linha[] = [];
  if (!Number.isNaN(desde)) {
    concluidas.forEach(os => {
      if (os.status !== "concluido" || os.retiradoEm || os.abandonadoEm || !os.closedAt) return;
      const fechada = new Date(os.closedAt).getTime();
      if (Number.isNaN(fechada) || fechada < desde) return;
      prontas.push(item(os, diasCivisDesde(os.closedAt, agora) as number));
    });
  }

  return {
    orcamentoAtrasado: alerta(orcamentoAtrasado),
    aguardandoAprovacao: alerta(aguardandoAprovacao),
    // Hoje antes de amanhã.
    entregasHojeAmanha: alerta(entregasHojeAmanha, false),
    prontasSemRetirada: alerta(prontas),
    perto90: alerta(prontas.filter(p => p.dias >= DIAS_PERTO_DO_ABANDONO))
  };
};
