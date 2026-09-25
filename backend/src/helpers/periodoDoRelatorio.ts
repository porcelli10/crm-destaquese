/*
 * O período do relatório, dito por atalho ou por data.
 *
 * A tela de Relatórios tem dois campos de data e uma pessoa olhando o
 * calendário. Quem chama a API não tem nem uma coisa nem outra: o agente de IA
 * recebe "quantos atendimentos hoje?" e o n8n roda de madrugada — os dois
 * precisam dizer o RECORTE, não calcular datas.
 */

/**
 * O fuso do relatório, em minutos.
 *
 * **Não é o fuso do servidor, e essa é a armadilha.** O `buildWhere` do
 * `TicketsReportService` crava `-03:00` nas duas pontas do período
 * (`'<data> 00:00:00-03:00'`), e o `config/database.ts` também. Calculando
 * "hoje" pelo relógio do container — que roda em UTC — às 21h no Brasil o
 * atalho `hoje` viraria a data de amanhã, e o relatório voltaria **zerado**:
 * sem erro em lugar nenhum, só um número errado nas três horas mais movimentadas
 * do dia.
 */
const FUSO_EM_MINUTOS = -3 * 60;

const UM_DIA = 24 * 60 * 60 * 1000;

/** O dia civil (YYYY-MM-DD) daquele instante, no fuso do relatório. */
export const diaCivil = (instante: number): string =>
  new Date(instante + FUSO_EM_MINUTOS * 60 * 1000).toISOString().slice(0, 10);

export type Periodo = { dateFrom?: string; dateTo?: string };

/**
 * Os atalhos aceitos. Lista FECHADA de propósito — ver `resolverPeriodo`.
 *
 * `7d` são os últimos 7 dias civis **incluindo hoje** (hoje menos 6). É o que
 * um painel quer dizer com "últimos 7 dias"; contar 7 dias cheios ANTES de hoje
 * deixaria o dia corrente de fora, e é justamente ele que quem pergunta está
 * olhando.
 */
export const ATALHOS = [
  "hoje",
  "ontem",
  "7d",
  "14d",
  "30d",
  "90d",
  "mes",
  "mes-anterior",
  "tudo"
] as const;

export type Atalho = (typeof ATALHOS)[number];

export const ehAtalho = (valor: any): valor is Atalho =>
  ATALHOS.includes(String(valor) as Atalho);

/**
 * O atalho quando ninguém escolheu nada.
 *
 * **Não é "tudo".** Sem período, o `buildWhere` não filtra data nenhuma e o
 * relatório passa a descrever a base inteira — na IBTECH são 6.522
 * atendimentos desde fevereiro. O agente de IA perguntado "como foi hoje?"
 * responderia aquele número, e ninguém teria como notar: o valor é real, só não
 * é do dia. Um recorte errado que parece certo é o pior resultado possível
 * desta API.
 *
 * 30 dias porque é a janela em que a operação já se mede (é o recorte de todas
 * as medições anotadas no CLAUDE.md), e `tudo` continua disponível para quem
 * quiser mesmo a base inteira — dizendo isso com todas as letras.
 */
export const ATALHO_PADRAO: Atalho = "30d";

/** `AAAA-MM-DD`, e nada mais. Ver `resolverPeriodo` sobre por que o formato
 * errado é erro e não descarte. */
export const ehDataCivil = (valor: any): boolean =>
  typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor);

const ehData = ehDataCivil;

/*
 * As duas pontas do dia civil, como INSTANTE.
 *
 * O `buildWhere` dos Relatórios escreve isto em SQL cru
 * (`'<data> 00:00:00-03:00'`) porque a mesma condição entra em dois pontos da
 * consulta. Quem filtra pelo Sequelize — o quadro do Kanban — precisa do
 * mesmo corte como `Date`, e o valor vai como parâmetro em vez de texto
 * concatenado.
 *
 * **O offset é cravado, e é isso que importa.** `startOfDay(parseISO(dia))`
 * usa o fuso do PROCESSO, que em produção é UTC: a meia-noite calculada assim
 * cai às 21h do dia anterior no Brasil, e o filtro de "hoje" traria as três
 * últimas horas de ontem e perderia as três últimas de hoje — sem erro em
 * lugar nenhum. É a mesma armadilha que o `FUSO_EM_MINUTOS` acima existe para
 * fechar.
 */
export const inicioDoDia = (dia: string): Date =>
  new Date(`${dia}T00:00:00.000-03:00`);

export const fimDoDia = (dia: string): Date =>
  new Date(`${dia}T23:59:59.999-03:00`);

const janelaDeDias = (dias: number, agora: number): Periodo => ({
  dateFrom: diaCivil(agora - (dias - 1) * UM_DIA),
  dateTo: diaCivil(agora)
});

const doAtalho = (atalho: Atalho, agora: number): Periodo => {
  const hoje = diaCivil(agora);

  switch (atalho) {
    case "tudo":
      // Sem as duas datas o `buildWhere` não acrescenta condição de período —
      // é assim que "a base inteira" se diz.
      return {};
    case "hoje":
      return { dateFrom: hoje, dateTo: hoje };
    case "ontem": {
      const ontem = diaCivil(agora - UM_DIA);
      return { dateFrom: ontem, dateTo: ontem };
    }
    case "7d":
      return janelaDeDias(7, agora);
    case "14d":
      return janelaDeDias(14, agora);
    case "30d":
      return janelaDeDias(30, agora);
    case "90d":
      return janelaDeDias(90, agora);
    case "mes":
      // O mês CORRENTE, do dia 1 até hoje — e não os últimos 30 dias. São
      // perguntas diferentes, e no dia 3 a diferença é de um mês inteiro.
      return { dateFrom: `${hoje.slice(0, 7)}-01`, dateTo: hoje };
    case "mes-anterior": {
      // O mês fechado. A primeira do mês corrente menos um dia cai no último
      // dia do mês anterior — sem precisar saber quantos dias ele tem nem se o
      // ano é bissexto.
      const primeiroDoMes = Date.parse(`${hoje.slice(0, 7)}-01T12:00:00Z`);
      const ultimoDoAnterior = diaCivil(primeiroDoMes - UM_DIA);
      return {
        dateFrom: `${ultimoDoAnterior.slice(0, 7)}-01`,
        dateTo: ultimoDoAnterior
      };
    }
    default:
      return {};
  }
};

export interface PeriodoResolvido extends Periodo {
  /** O atalho que valeu, ou `null` quando as datas vieram à mão. */
  atalho: Atalho | null;
}

/**
 * Resolve o período a partir do que chegou na query string.
 *
 * **Data explícita vence o atalho**, e o atalho inválido é ERRO — nunca um
 * padrão calado. Um `periodo=semana` escrito errado que caísse em "30 dias"
 * faria o agente afirmar o número de um mês achando que é o da semana, e o
 * único jeito de descobrir seria conferir à mão. Erro com a lista de opções
 * dentro custa uma tentativa ao chamador e não custa um número errado a
 * ninguém.
 *
 * `agora` é injetável só para o teste não depender do relógio.
 */
export const resolverPeriodo = (
  entrada: { periodo?: any; dateFrom?: any; dateTo?: any },
  agora: number = Date.now()
): PeriodoResolvido => {
  const { periodo, dateFrom, dateTo } = entrada;

  // Uma ponta só é aceita de propósito: "de 01/08 até hoje" é uma pergunta
  // legítima, e obrigar a mandar as duas faria o chamador ter de calcular
  // justamente a data que ele não sabe.
  if (ehData(dateFrom) || ehData(dateTo)) {
    return {
      atalho: null,
      dateFrom: ehData(dateFrom) ? dateFrom : undefined,
      dateTo: ehData(dateTo) ? dateTo : undefined
    };
  }

  // Data no formato errado não é ignorada: `2026/08/01` e `01-08-2026` são o
  // erro de digitação mais comum, e o `buildWhere` os descarta em silêncio —
  // o chamador receberia o período padrão acreditando ter filtrado.
  if (dateFrom !== undefined && dateFrom !== "") {
    throw new Error("dateFrom precisa estar no formato AAAA-MM-DD");
  }
  if (dateTo !== undefined && dateTo !== "") {
    throw new Error("dateTo precisa estar no formato AAAA-MM-DD");
  }

  if (periodo === undefined || periodo === null || periodo === "") {
    return { atalho: ATALHO_PADRAO, ...doAtalho(ATALHO_PADRAO, agora) };
  }

  if (!ehAtalho(periodo)) {
    throw new Error(
      `periodo inválido: "${periodo}". Use ${ATALHOS.join(", ")} — ou mande dateFrom/dateTo no formato AAAA-MM-DD.`
    );
  }

  return { atalho: periodo, ...doAtalho(periodo, agora) };
};
