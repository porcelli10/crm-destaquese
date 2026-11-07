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
