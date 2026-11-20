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
 * | `lembreteKanbanCards` | `enabled` = aviso em CARDS, por pessoa (ver o fim do arquivo) | resumo por coluna |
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

/* -------------------------------------------------------------------------
 * O lembrete EM CARDS (2026-11-20)
 *
 * Medido em 20/11: o aviso por coluna dobrou os movimentos na hora das 17h na
 * primeira semana e voltou quase ao nível de antes na segunda. Ele diz
 * "39 cards em Em aberto" para a empresa inteira — não é tarefa de ninguém, e
 * resolver exige ir ao quadro arrastar. Neste modo cada pessoa recebe OS CARDS
 * DELA (até `MAX_CARDS_NO_AVISO`), com botões que movem o card ali mesmo.
 *
 * - **Liga por empresa**, chave `lembreteKanbanCards` (`enabled`). Ausente =
 *   o resumo por coluna de sempre. Nasce desligado, como o próprio lembrete.
 * - **Só sai para quem tem o que fazer**: sem card parado, sem aviso.
 * - **Card sem atendente** (só a IA atendeu) vai para os admins.
 * - **Mover é o MESMO caminho do quadro** (`PUT /kanban/tickets/:id/column`):
 *   conversão, O.S. e automações da coluna valem igual. O botão só existe
 *   quando o funil do card tem coluna com aquele papel.
 * - **"Ainda negociando"** tira o card do aviso por `DIAS_DO_ADIAMENTO` dias
 *   (evento `snoozed` em `KanbanReminderEvents`); o quadro não muda.
 * - **"Não fazer nada"** (evento `ignored`) tira o card do aviso enquanto ele
 *   estiver naquela coluna; se mudar de coluna e parar de novo, volta.
 * ----------------------------------------------------------------------- */

export const lerModoCards = (valor: unknown): boolean =>
  String(valor ?? "").trim() === "enabled";

/** Teto de cards por aviso: cinco se resolvem em um minuto; quarenta, ninguém lê. */
export const MAX_CARDS_NO_AVISO = 5;

/** "Ainda negociando": por quantos dias o card fica fora do aviso. */
export const DIAS_DO_ADIAMENTO = 3;

/** "Lembrar em 30 min". */
export const MINUTOS_DO_LEMBRAR_DEPOIS = 30;

/** O que a TELA pode registrar (o `snoozed` tem rota própria). */
export const EVENTOS_DA_TELA = [
  "shown",
  "later",
  "dismissed",
  "opened_kanban",
  "moved"
] as const;

export type PapelDoDestino = "scheduled" | "closed" | "lost";

/** Um card parado com o dono, como vem da consulta. */
export interface CardParadoComDono {
  ticketId: number;
  uuid: string | null;
  userId: number | null;
  nome: string | null;
  numero: string | null;
  tagId: number;
  coluna: string;
  pipelineId: number | null;
  entrouEm: Date | string;
  /** Quantos cards parados o dono tem ao todo (a consulta devolve só os primeiros). */
  total: number;
}

/** Uma coluna do funil com papel de agendado, fechamento ou perda. */
export interface DestinoDoFunil {
  tagId: number;
  nome: string;
  pipelineId: number | null;
  papel: PapelDoDestino | null;
}

export interface UsuarioDoAviso {
  id: number;
  name: string;
  profile: string;
}

export interface OpcaoDeDestino {
  tagId: number;
  nome: string;
}

export interface CardDoAviso {
  ticketId: number;
  uuid: string | null;
  nome: string;
  coluna: string;
  dias: number;
  semDono: boolean;
  destinos: Record<PapelDoDestino, OpcaoDeDestino[]>;
}

export interface AvisoDeCards {
  tipo: "lembreteKanban";
  central: true;
  modo: "cards";
  titulo: string;
  cards: CardDoAviso[];
  /** Cards parados da pessoa que não couberam no aviso. */
  outros: number;
  /** Só para admin: quantos cards parados cada atendente tem. */
  equipe: { nome: string; total: number }[];
  diasDoAdiamento: number;
}

const primeiroNome = (nome: string): string =>
  String(nome || "").trim().split(/\s+/)[0] || "";

/** "Maria Souza (final 2833)": o nome do contato e o fim do número, para achar no quadro. */
const nomeDoCard = (c: CardParadoComDono): string => {
  const nome = String(c.nome || "").trim();
  const digitos = String(c.numero || "").replace(/\D/g, "");
  const final = digitos.length >= 4 ? ` (final ${digitos.slice(-4)})` : "";
  // Contato sem nome costuma ter o próprio número no lugar do nome.
  const soNumero = !nome || nome.replace(/\D/g, "") === digitos;
  return `${soNumero ? "Contato sem nome" : nome}${final}`;
};

const idDoFunil = (v: unknown): number | null =>
  v === null || v === undefined || v === "" ? null : Number(v);

/**
 * Os avisos de UMA empresa, um por pessoa — `Map<userId, aviso>`. Quem não tem
 * o que fazer não entra no mapa (e não recebe nada).
 *
 * - Atendente: os cards dele.
 * - Admin: os dele, depois os sem atendente, e a contagem da equipe.
 */
export const montarAvisosDeCards = (
  cardsBrutos: CardParadoComDono[],
  destinos: DestinoDoFunil[],
  usuarios: UsuarioDoAviso[],
  agora: number = Date.now()
): Map<number, AvisoDeCards> => {
  // Um ticket com duas etiquetas de coluna viria duas vezes: fica a mais antiga.
  const vistos = new Set<number>();
  const cards = (cardsBrutos || []).filter(c => {
    const id = Number(c.ticketId);
    if (!id || vistos.has(id)) return false;
    vistos.add(id);
    return true;
  });

  const paraTela = (c: CardParadoComDono): CardDoAviso => {
    const funil = idDoFunil(c.pipelineId);
    const doFunil = (papel: PapelDoDestino): OpcaoDeDestino[] =>
      (destinos || [])
        .filter(
          d =>
            d.papel === papel &&
            idDoFunil(d.pipelineId) === funil &&
            Number(d.tagId) !== Number(c.tagId)
        )
        .map(d => ({ tagId: Number(d.tagId), nome: String(d.nome || "").trim() }));
    const entrou = new Date(c.entrouEm).getTime();
    return {
      ticketId: Number(c.ticketId),
      uuid: c.uuid || null,
      nome: nomeDoCard(c),
      coluna: String(c.coluna || "").trim() || "Sem nome",
      dias: Number.isFinite(entrou)
        ? Math.max(0, Math.floor((agora - entrou) / DIA_MS))
        : 0,
      semDono: !c.userId,
      destinos: {
        scheduled: doFunil("scheduled"),
        closed: doFunil("closed"),
        lost: doFunil("lost")
      }
    };
  };

  const porDono = new Map<number, CardParadoComDono[]>();
  cards.forEach(c => {
    const dono = Number(c.userId) || 0;
    porDono.set(dono, [...(porDono.get(dono) || []), c]);
  });
  const totalDe = (dono: number): number =>
    Number((porDono.get(dono) || [])[0]?.total) || 0;

  const semDono = porDono.get(0) || [];
  const totalSemDono = totalDe(0);
  const nomes = new Map((usuarios || []).map(u => [Number(u.id), u.name]));
  const avisos = new Map<number, AvisoDeCards>();

  (usuarios || []).forEach(u => {
    const id = Number(u.id);
    const meus = porDono.get(id) || [];
    const meuTotal = totalDe(id);
    const admin = String(u.profile || "") === "admin";

    const escolhidos = admin
      ? [...meus, ...semDono].slice(0, MAX_CARDS_NO_AVISO)
      : meus.slice(0, MAX_CARDS_NO_AVISO);

    const equipe = admin
      ? [
          ...Array.from(porDono.keys())
            .filter(dono => dono !== 0 && dono !== id)
            .map(dono => ({
              nome: nomes.get(dono) || "Atendente removido",
              total: totalDe(dono)
            })),
          ...(totalSemDono > 0
            ? [{ nome: "Sem atendente", total: totalSemDono }]
            : [])
        ].sort((a, b) => b.total - a.total)
      : [];

    if (!escolhidos.length && !equipe.length) return;

    const totalDaPessoa = meuTotal + (admin ? totalSemDono : 0);
    const nome = primeiroNome(u.name);
    const titulo = !escolhidos.length
      ? "Kanban da equipe pra atualizar"
      : meuTotal > 0
      ? `${nome ? `${nome}, ` : ""}${meuTotal} ${
          meuTotal === 1 ? "card seu está parado" : "cards seus estão parados"
        }`
      : `${totalSemDono} ${
          totalSemDono === 1
            ? "card sem atendente está parado"
            : "cards sem atendente estão parados"
        }`;

    avisos.set(id, {
      tipo: "lembreteKanban",
      central: true,
      modo: "cards",
      titulo,
      cards: escolhidos.map(paraTela),
      outros: Math.max(0, totalDaPessoa - escolhidos.length),
      equipe,
      diasDoAdiamento: DIAS_DO_ADIAMENTO
    });
  });

  return avisos;
};

/**
 * Quem abre o painel DEPOIS do horário ainda vê o aviso de hoje? Só recebia
 * quem estava com o painel aberto naquele minuto.
 *
 * `eventos` são os da pessoa desde o horário de hoje. Sem nenhum, não viu:
 * mostra. Se o último foi "lembrar depois" e o prazo passou, mostra de novo.
 * Qualquer outro último evento (viu, fechou, foi ao Kanban) encerra o dia.
 */
export const aindaDeveVerHoje = (
  eventos: { type: string; createdAt: Date | string }[],
  agora: number = Date.now()
): boolean => {
  const relevantes = (eventos || [])
    .filter(e =>
      ["shown", "later", "dismissed", "opened_kanban"].includes(String(e.type))
    )
    .map(e => ({ type: String(e.type), em: new Date(e.createdAt).getTime() }))
    .filter(e => Number.isFinite(e.em))
    .sort((a, b) => a.em - b.em);
  if (!relevantes.length) return true;
  const ultimo = relevantes[relevantes.length - 1];
  return (
    ultimo.type === "later" &&
    agora - ultimo.em >= MINUTOS_DO_LEMBRAR_DEPOIS * 60 * 1000
  );
};

/**
 * Há quantos minutos o horário de HOJE passou — `null` se hoje não é dia de
 * lembrete ou se o horário ainda não chegou. Recebe as partes locais (Brasil)
 * prontas, para não refazer aqui a conta de fuso do `horarioDeExpediente`.
 */
export const minutosDesdeOHorarioDeHoje = (
  config: Pick<ConfigDoLembrete, "time" | "weekdays">,
  local: { dia: number; minutosDoDia: number }
): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(config.time || "").trim());
  if (!m || Number(m[1]) > 23 || Number(m[2]) > 59) return null;
  const alvo = Number(m[1]) * 60 + Number(m[2]);
  const hoje = DIAS_DA_SEMANA[local.dia];
  if (!hoje || !(config.weekdays || []).includes(hoje)) return null;
  return local.minutosDoDia >= alvo ? local.minutosDoDia - alvo : null;
};
