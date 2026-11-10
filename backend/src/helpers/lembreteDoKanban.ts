/**
 * O lembrete diário de "atualize o Kanban": um popup central, por empresa,
 * num horário configurável (ex.: 17h, um pouco antes do fim do expediente),
 * para a equipe mover os cards para a etapa em que cada atendimento realmente
 * está. Pedido do Fabio.
 *
 * Este arquivo é só a REGRA — ler a configuração que mora em `Settings` e
 * decidir os padrões. Quem decide "é agora?" é o `estaNaHora` da recorrência
 * das automações do Kanban (mesma janela, mesmo fuso), e quem emite o socket é
 * o `AvisarLembreteKanbanService`. Separado para ser testável sem banco nem
 * socket, como `statusDoFunil` e `saudacaoAoAceitar`.
 *
 * ## Quatro chaves em `Settings`, por empresa
 *
 * | chave | o quê | ausente / vazio |
 * |---|---|---|
 * | `lembreteKanbanAtivo` | `enabled`/`disabled` | **desligado** |
 * | `lembreteKanbanHorario` | `"HH:MM"` no fuso do Brasil | `17:00` |
 * | `lembreteKanbanDias` | JSON de dias da semana (em inglês) | seg–sex |
 * | `lembreteKanbanTexto` | o texto do aviso | o padrão abaixo |
 * | `lembreteKanbanDiasParado` | dias na coluna para o card contar como parado | `7` |
 * | `lembreteKanbanColunasIgnoradas` | JSON de ids de colunas fora do resumo | nenhuma |
 * | `lembreteKanbanUltimoEnvio` | ISO do último aviso (escrito pelo serviço) | nunca enviado |
 *
 * ## O resumo de cards parados (2026-11-10)
 *
 * Pedido do Fabio: em vez de só "atualize o Kanban", o aviso lista POR COLUNA
 * quantos cards estão lá há mais de N dias e há quanto tempo está o mais
 * antigo, e diz quando a coluna já aparecia no aviso anterior.
 *
 * "Já estava no aviso anterior" não guarda lista de ids: um card que entrou
 * na coluna antes de `ultimoEnvio − N dias` já estava parado havia N dias
 * quando o aviso anterior saiu, e continua na mesma linha de `TicketTags`
 * (mover o card apaga a linha e cria outra com data nova). Só a data do último
 * envio é guardada.
 *
 * **Nasce DESLIGADO** — ele manda um popup para TODO mundo com o painel aberto,
 * e ligar isso em toda empresa por efeito de um deploy é a surpresa que este
 * projeto evita. Mesma régua do despausar-inativo e da cobrança automática.
 */

/** Os dias em inglês, o mesmo vocabulário do horário de expediente e da recorrência. */
export const DIAS_DA_SEMANA = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday"
];

/** O padrão é seg–sex: o lembrete é sobre o expediente, não sobre o fim de semana. */
export const DIAS_UTEIS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday"
];

export const HORARIO_PADRAO = "17:00";

export const TEXTO_PADRAO =
  "O Kanban precisa ser atualizado antes do fim do expediente. Mova os cards para a etapa em que cada atendimento realmente está.";

export interface ConfigDoLembrete {
  ativo: boolean;
  time: string;
  weekdays: string[];
  texto: string;
}

/** O que cada chave guarda, como veio do banco (string ou ausente). */
export interface ValoresDoLembrete {
  ativo?: string | null;
  horario?: string | null;
  dias?: string | null;
  texto?: string | null;
}

/**
 * Os dias escolhidos, saindo do JSON guardado.
 *
 * Valor inválido (JSON quebrado, dia que não existe, lista vazia) cai no padrão
 * seg–sex, nunca em "nenhum dia" — isso faria o lembrete nunca disparar sem
 * ninguém entender por quê. A tela valida antes; aqui é a rede.
 */
export const lerDiasDoLembrete = (valor: unknown): string[] => {
  let bruto: unknown = valor;
  if (typeof valor === "string") {
    try {
      bruto = JSON.parse(valor);
    } catch (e) {
      bruto = null;
    }
  }
  if (!Array.isArray(bruto)) return [...DIAS_UTEIS];

  const dias = Array.from(
    new Set(bruto.map(d => String(d)).filter(d => DIAS_DA_SEMANA.includes(d)))
  );
  return dias.length ? dias : [...DIAS_UTEIS];
};

/** Monta a configuração a partir dos valores crus das quatro chaves. */
export const montarConfigDoLembrete = (
  valores: ValoresDoLembrete
): ConfigDoLembrete => ({
  ativo: valores.ativo === "enabled",
  time: (valores.horario || "").trim() || HORARIO_PADRAO,
  weekdays: lerDiasDoLembrete(valores.dias),
  texto: (valores.texto || "").trim() || TEXTO_PADRAO
});

export const LIMIAR_PADRAO_DIAS = 7;

/** Dias na coluna para contar como parado; inválido cai no padrão. */
export const lerLimiarDeDias = (valor: unknown): number => {
  const n = Number(String(valor ?? "").trim());
  if (!Number.isInteger(n) || n < 1 || n > 365) return LIMIAR_PADRAO_DIAS;
  return n;
};

/** Uma coluna com cards parados, como vem da consulta. */
export interface ColunaParada {
  coluna: string;
  total: number;
  maisAntigoEm: Date | string;
  /** Quantos desses já estavam parados no aviso anterior. */
  jaEstavam: number;
}

export interface ItemDoResumo {
  coluna: string;
  total: number;
  diasMaisAntigo: number;
  jaEstava: boolean;
}

export interface ResumoDoKanban {
  titulo: string;
  itens: ItemDoResumo[];
  /** Colunas que não couberam na lista. */
  outras: number;
  mensagem: string;
}

/** Teto de linhas no aviso; o resto vira "e mais N colunas". */
export const MAX_COLUNAS_NO_AVISO = 8;

const DIA_MS = 24 * 60 * 60 * 1000;

/**
 * Monta o resumo a partir das colunas paradas. Sem coluna parada devolve
 * `null`, e quem chama manda o texto de sempre.
 *
 * Ordena pela quantidade e, no empate, pelo card mais antigo: o que mais pesa
 * no quadro vem primeiro.
 */
export const montarResumoDoKanban = (
  colunas: ColunaParada[],
  agora: number = Date.now()
): ResumoDoKanban | null => {
  const itens = (colunas || [])
    .map(c => {
      const antigo = new Date(c.maisAntigoEm).getTime();
      return {
        coluna: String(c.coluna || "").trim() || "Sem nome",
        total: Number(c.total) || 0,
        diasMaisAntigo: Number.isFinite(antigo)
          ? Math.max(0, Math.floor((agora - antigo) / DIA_MS))
          : 0,
        jaEstava: Number(c.jaEstavam) > 0
      };
    })
    .filter(i => i.total > 0)
    .sort(
      (a, b) => b.total - a.total || b.diasMaisAntigo - a.diasMaisAntigo
    );

  if (!itens.length) return null;

  const visiveis = itens.slice(0, MAX_COLUNAS_NO_AVISO);
  const algumJaEstava = itens.some(i => i.jaEstava);

  return {
    titulo: "Kanban pra atualizar",
    itens: visiveis,
    outras: itens.length - visiveis.length,
    mensagem: algumJaEstava
      ? "Alguns já estavam no aviso anterior, consegue atualizar hoje? É só mover pra etapa certa ou finalizar com o motivo."
      : "É só mover pra etapa certa ou finalizar com o motivo."
  };
};

/** Uma linha do resumo em texto, para a notificação do sistema e o log. */
export const linhaDoItem = (i: ItemDoResumo): string =>
  `${i.total} ${i.total === 1 ? "card" : "cards"} em "${i.coluna}" ` +
  `(o mais antigo há ${i.diasMaisAntigo} ${i.diasMaisAntigo === 1 ? "dia" : "dias"})` +
  (i.jaEstava ? ", já estava no aviso anterior" : "");

/**
 * As colunas que a empresa tirou do resumo — onde o card fica parado de
 * propósito ("Ativo", "Inativo +12 meses"). JSON quebrado vira lista vazia.
 */
export const lerColunasIgnoradas = (valor: unknown): number[] => {
  let bruto: unknown = valor;
  if (typeof valor === "string") {
    try {
      bruto = JSON.parse(valor);
    } catch (e) {
      bruto = null;
    }
  }
  if (!Array.isArray(bruto)) return [];
  return Array.from(
    new Set(
      bruto.map(v => Number(v)).filter(n => Number.isInteger(n) && n > 0)
    )
  );
};
