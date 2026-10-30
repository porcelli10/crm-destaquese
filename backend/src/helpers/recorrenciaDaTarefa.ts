/**
 * A repetição da tarefa — "todo dia às 17h", "seg a sex às 9h", "todo dia 5".
 *
 * Uma tarefa recorrente é UMA linha: ela representa a ocorrência da vez
 * (`dueAt`) e anda para a próxima quando é concluída, ou sozinha quando a
 * próxima chega sem ninguém ter concluído a anterior. Não se gera uma linha
 * por ocorrência: seriam 365 tarefas por ano para um lembrete diário, e
 * apagar "a tarefa" exigiria apagar todas.
 *
 * O calendário é o do BRASIL (`-03:00` cravado, como `helpers/tarefa`): o
 * container roda em UTC, e às 21h de sexta no Brasil o processo já está no
 * sábado — "dias úteis" pularia a sexta à noite e apitaria no sábado.
 *
 * A HORA vem do próprio `dueAt`: quem escolheu "Quando: hoje 17:00" e "todo
 * dia" quer 17:00 todo dia. Não há segundo campo de horário para divergir.
 */

const FUSO_MS = 3 * 60 * 60 * 1000;
const DIA_MS = 24 * 60 * 60 * 1000;
/** Mais de um ano à frente sem achar ocorrência = recorrência sem dia possível. */
const TETO_DE_DIAS = 400;
/** Ocorrências perdidas que o job atravessa de uma vez (servidor fora por dias). */
const TETO_DE_PULOS = 1000;

export type Recorrencia =
  /** `dias`: 0 = domingo … 6 = sábado. Os sete = todo dia. */
  | { tipo: "semanal"; dias: number[] }
  /** `dia`: 1–31. Em mês mais curto, cai no último dia (31 → 30/02 → 28). */
  | { tipo: "mensal"; dia: number };

/** Os componentes do instante no relógio do Brasil. */
const noBrasil = (d: Date) => {
  const b = new Date(d.getTime() - FUSO_MS);
  return {
    ano: b.getUTCFullYear(),
    mes: b.getUTCMonth(),
    dia: b.getUTCDate(),
    semana: b.getUTCDay(),
    hora: b.getUTCHours(),
    minuto: b.getUTCMinutes()
  };
};

const instanteNoBrasil = (
  ano: number,
  mes: number,
  dia: number,
  hora: number,
  minuto: number
): Date => new Date(Date.UTC(ano, mes, dia, hora, minuto) + FUSO_MS);

const ultimoDiaDoMes = (ano: number, mes: number): number =>
  new Date(Date.UTC(ano, mes + 1, 0)).getUTCDate();

/**
 * Lê a recorrência como veio (objeto ou JSON). `null`/vazio = não repete.
 * Inválida é ERRO, não "não repete": um "todo dia" que caísse calado em
 * tarefa única apitaria uma vez e nunca mais, e ninguém ligaria o sintoma à
 * causa.
 *
 * Mensal sem `dia` usa o dia do prazo — é o que "todo mês" quer dizer quando
 * a pessoa marcou "Quando: 05/11".
 */
export const lerRecorrencia = (
  valor: unknown,
  dueAt: Date | null
): Recorrencia | null | "invalida" => {
  if (valor === null || valor === undefined || valor === "") return null;
  let v: any = valor;
  if (typeof v === "string") {
    try {
      v = JSON.parse(v);
    } catch {
      return "invalida";
    }
  }
  if (!v || typeof v !== "object") return "invalida";

  if (v.tipo === "semanal") {
    if (!Array.isArray(v.dias)) return "invalida";
    const dias = Array.from(
      new Set(v.dias.map((d: unknown) => Number(d)))
    ) as number[];
    if (!dias.length || dias.some(d => !Number.isInteger(d) || d < 0 || d > 6)) {
      return "invalida";
    }
    return { tipo: "semanal", dias: dias.sort((a, b) => a - b) };
  }

  if (v.tipo === "mensal") {
    const dia =
      v.dia !== undefined && v.dia !== null && v.dia !== ""
        ? Number(v.dia)
        : dueAt
        ? noBrasil(dueAt).dia
        : NaN;
    if (!Number.isInteger(dia) || dia < 1 || dia > 31) return "invalida";
    return { tipo: "mensal", dia };
  }

  return "invalida";
};

const casa = (rec: Recorrencia, ano: number, mes: number, dia: number): boolean => {
  if (rec.tipo === "semanal") {
    const semana = new Date(Date.UTC(ano, mes, dia)).getUTCDay();
    return rec.dias.includes(semana);
  }
  return dia === Math.min(rec.dia, ultimoDiaDoMes(ano, mes));
};

/**
 * A primeira ocorrência ESTRITAMENTE depois de `depoisDe`, na hora do `base`.
 * A busca começa no dia do `base` (no Brasil) e anda dia a dia — o teto de
 * 400 dias cobre o mensal e impede laço infinito com uma regra impossível.
 */
export const proximaOcorrencia = (
  rec: Recorrencia,
  base: Date,
  depoisDe: Date
): Date | null => {
  const b = noBrasil(base);
  const inicio = Date.UTC(b.ano, b.mes, b.dia);
  for (let i = 0; i <= TETO_DE_DIAS; i += 1) {
    const d = new Date(inicio + i * DIA_MS);
    const ano = d.getUTCFullYear();
    const mes = d.getUTCMonth();
    const dia = d.getUTCDate();
    if (!casa(rec, ano, mes, dia)) continue;
    const candidato = instanteNoBrasil(ano, mes, dia, b.hora, b.minuto);
    if (candidato.getTime() > depoisDe.getTime()) return candidato;
  }
  return null;
};

/**
 * O prazo que uma tarefa recorrente recém-criada (ou com prazo/regra
 * editados) passa a ter: a primeira ocorrência a partir do prazo marcado que
 * ainda não passou.
 *
 * Quem cria às 17:05 um "todo dia às 17:00" com "Quando: hoje 17:00" quer o
 * primeiro aviso amanhã — não um aviso imediato de algo que acabou de
 * vencer. E "dias úteis" marcado num sábado cai na segunda.
 */
export const primeiraOcorrencia = (
  rec: Recorrencia,
  dueAt: Date,
  agora: Date = new Date()
): Date => {
  const limite = Math.max(dueAt.getTime() - 1, agora.getTime());
  return proximaOcorrencia(rec, dueAt, new Date(limite)) || dueAt;
};

/**
 * Para onde a tarefa anda ao ser CONCLUÍDA: a próxima ocorrência depois do
 * prazo da vez e depois de agora. Concluir às 10h o lembrete das 17h de hoje
 * é "feito por hoje" — o próximo é amanhã; concluir às 20h um atrasado, idem.
 */
export const ocorrenciaAposConcluir = (
  rec: Recorrencia,
  dueAt: Date,
  agora: Date = new Date()
): Date | null => {
  const limite = Math.max(dueAt.getTime(), agora.getTime());
  return proximaOcorrencia(rec, dueAt, new Date(limite));
};

/**
 * A ocorrência que deveria estar valendo agora, para a tarefa que NINGUÉM
 * concluiu: se o aviso da próxima já chegou, a anterior ficou para trás e a
 * tarefa anda — senão o lembrete das 17h apitaria uma vez e a tarefa ficaria
 * "vencida" para sempre, sem apitar amanhã.
 *
 * Pula de uma vez as ocorrências perdidas (servidor fora por dias) e para na
 * mais recente cujo aviso já chegou: um aviso só, não um por dia perdido.
 * Devolve `null` quando não há o que andar.
 */
export const ocorrenciaVigente = (
  rec: Recorrencia,
  dueAt: Date,
  lembreteMin: number,
  agora: Date = new Date()
): Date | null => {
  const antecedencia = Math.max(0, lembreteMin || 0) * 60 * 1000;
  let atual = dueAt;
  let andou = false;
  for (let i = 0; i < TETO_DE_PULOS; i += 1) {
    const proxima = proximaOcorrencia(rec, atual, atual);
    if (!proxima) break;
    if (proxima.getTime() - antecedencia > agora.getTime()) break;
    atual = proxima;
    andou = true;
  }
  return andou ? atual : null;
};

const NOMES_DOS_DIAS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "todo dia", "seg a sex", "seg, qua e sex", "todo dia 5" — para log e testes. */
export const descreverRecorrencia = (rec: Recorrencia | null): string => {
  if (!rec) return "não repete";
  if (rec.tipo === "mensal") return `todo dia ${rec.dia} do mês`;
  const d = rec.dias;
  if (d.length === 7) return "todo dia";
  if (d.join() === "1,2,3,4,5") return "seg a sex";
  const nomes = d.map(n => NOMES_DOS_DIAS[n]);
  return nomes.length === 1
    ? `toda ${nomes[0]}`
    : `${nomes.slice(0, -1).join(", ")} e ${nomes[nomes.length - 1]}`;
};

/**
 * Duas regras são a mesma? Por VALOR, nunca por `JSON.stringify` do objeto:
 * o JSONB do Postgres devolve as chaves em outra ordem (`{"dias","tipo"}`), e
 * a comparação crua acusaria mudança em toda edição — reposicionando o prazo
 * de quem só corrigiu o título.
 */
export const mesmaRecorrencia = (
  a: Recorrencia | null | undefined,
  b: Recorrencia | null | undefined
): boolean => {
  const chave = (r: Recorrencia | null | undefined): string => {
    if (!r) return "";
    if (r.tipo === "mensal") return `mensal:${Number(r.dia)}`;
    return `semanal:${[...(r.dias || [])].map(Number).sort((x, y) => x - y).join(",")}`;
  };
  return chave(a) === chave(b);
};
