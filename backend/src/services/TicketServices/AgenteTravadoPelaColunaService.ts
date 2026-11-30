import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { logger } from "../../utils/logger";

/**
 * A coluna do Kanban que NÃO deixa o agente de IA ser retomado.
 *
 * ## O que ela resolve
 *
 * Aceitar um atendimento PAUSA o agente naquele contato; devolver para a fila
 * (`ticket.returned`), finalizar (`ticket.closed`) e a ação "Retomar o agente
 * de IA" de uma automação o RETOMAM. São três portas, e até aqui não havia
 * como fechá-las para um lead específico: um card em "Negociação" ou
 * "Financeiro" — etapas em que quem fala é gente — voltava a ter o robô
 * respondendo assim que alguém encerrasse o atendimento, ou depois de três
 * horas paradas, pelo job de despausa.
 *
 * A única coluna que já tinha isso era **Suporte**, cravada pelo NOME dentro
 * do `paraFilaDeSuporte`. `Tags.manterAgentePausado` é essa mesma ideia
 * virada em configuração, coluna a coluna.
 *
 * ## A guarda mora no DispatchAutomationWebhook, e isso é o desenho
 *
 * Os três eventos saem por lá — é o gargalo único de tudo que fala com o
 * agente. Conferindo ali, nenhum caminho escapa, **inclusive os que ainda não
 * existem**: um evento de retomada novo nasce coberto. Espalhar a régua pelos
 * três chamadores seria a divergência de sempre — um deles respeitaria a
 * trava e o outro não, e o sintoma seria "às vezes o robô volta sozinho".
 *
 * ## Só SAIR da coluna solta o robô
 *
 * A saída é o gatilho, e é ela que impede a trava de virar armadilha: sem uma
 * porta de saída, um card esquecido numa coluna travada ficaria com a IA muda
 * para sempre e ninguém saberia por quê. Quem dispara é
 * `retomarAgenteAoSairDaColuna`, chamada pelos dois caminhos que tiram o card
 * de uma coluna — a troca (`SetTicketKanbanColumnService`) e a saída do funil
 * (`SetTicketStageService`).
 */

/** Coluna marcada? Aceita a linha crua do banco e o objeto do model. */
export const colunaTravaOAgente = (
  coluna: { manterAgentePausado?: boolean | null } | null | undefined
): boolean => Boolean(coluna?.manterAgentePausado);

/**
 * Os eventos que RETOMAM o agente, e portanto os que a trava bloqueia.
 *
 * `ticket.accepted` e `ticket.assigned` (que pausam) ficam de fora de
 * propósito: pausar um contato numa coluna cuja regra é "fique pausado" é o
 * comportamento desejado, não algo a impedir. Quem traduz estes nomes em ação
 * é o `acaoPorEvento` do repositório do agente — a lista aqui espelha o lado
 * dele que responde "retomar".
 */
export const EVENTOS_QUE_RETOMAM_O_AGENTE = new Set([
  "ticket.returned",
  "ticket.closed",
  "agent.resume",
  // O cliente reabriu o fechado (2026-11-12): pede ao agente que se solte — coluna que trava segura.
  "ticket.reopened",
  // Ligar o follow-up tira a pausa do agente: numa coluna que o mantém pausado,
  // é uma retomada como as outras.
  "agent.followup"
]);

/**
 * Quais destes atendimentos estão numa coluna que mantém o agente pausado.
 *
 * Em LOTE porque o chamador mais caro é o job de despausa, que avalia até 200
 * candidatos por rodada, de dez em dez minutos: uma consulta por ticket seriam
 * 200 idas ao banco para sempre. É a mesma forma do `MAX(createdAt)` agregado
 * que aquele job já usa para a última mensagem.
 */
export const ticketsComAgenteTravado = async (
  companyId: number,
  ticketIds: number[]
): Promise<Set<number>> => {
  if (!ticketIds.length) return new Set();

  const linhas: any[] = await TicketTag.findAll({
    where: { ticketId: { [Op.in]: ticketIds } },
    attributes: ["ticketId"],
    include: [
      {
        model: Tag,
        // Só o filtro interessa: o `required: true` transforma o include em
        // INNER JOIN e é ele que faz a consulta devolver apenas os travados.
        attributes: [],
        required: true,
        // Coluna (kanban=1) OU etiqueta (kanban=0): as duas travam com a
        // mesma régua desde 2026-10-03 — ver EtiquetaQuePausaAgenteService.
        where: { companyId, manterAgentePausado: true }
      }
    ],
    raw: true
  });

  return new Set(linhas.map(linha => Number(linha.ticketId)));
};

/**
 * Este atendimento está numa coluna que mantém o agente pausado?
 *
 * **Nunca lança, e na dúvida diz que NÃO está travado.** Ela é conferida no
 * caminho de eventos que já é best-effort: uma falha de banco não pode virar
 * um `ticket.closed` engolido, porque isso deixaria o contato pausado sem
 * ninguém ter configurado nada — o defeito mais difícil de diagnosticar que
 * esta função poderia produzir. O erro fica no log e o evento segue.
 */
export const agenteTravadoPelaColuna = async (
  companyId: number,
  ticketId: number
): Promise<boolean> => {
  try {
    const travados = await ticketsComAgenteTravado(companyId, [ticketId]);
    return travados.has(ticketId);
  } catch (erro: any) {
    logger.warn(
      `[travaDoAgente] não consegui conferir a coluna do ticket ${ticketId} ` +
        `(empresa ${companyId}): ${erro?.message || erro}`
    );
    return false;
  }
};

/**
 * Nome da etiqueta/coluna que mantém o agente pausado neste atendimento, ou `null`.
 *
 * Vai em TODA mensagem do cliente encaminhada ao agente (`agenteTravado`,
 * 2026-11-30): a trava não pode depender só do `agent.pause` disparado quando a
 * etiqueta entrou — perdido esse aviso, a IA falava por cima de "IA Desligada"
 * (11 atendimentos em 3 dias: PyPlay, Tupa, Oficial TI, Mac Fix…). Com o nome em
 * cada mensagem, o agente se repausa sozinho e não responde.
 *
 * **Nunca lança**: falha de banco devolve `null` e a mensagem segue como antes.
 */
export const etiquetaQueTravaOAgente = async (
  companyId: number | null | undefined,
  ticketId: number | null | undefined
): Promise<string | null> => {
  if (!companyId || !ticketId) return null;
  try {
    const linha: any = await TicketTag.findOne({
      where: { ticketId },
      attributes: ["ticketId"],
      include: [
        {
          model: Tag,
          attributes: ["name"],
          required: true,
          where: { companyId, manterAgentePausado: true }
        }
      ]
    });
    const nome = linha?.tag?.name ?? linha?.Tag?.name ?? null;
    return linha ? String(nome || "etiqueta que mantém o agente pausado") : null;
  } catch (erro: any) {
    logger.warn(
      `[travaDoAgente] não consegui conferir a trava do ticket ${ticketId} ` +
        `(empresa ${companyId}): ${erro?.message || erro}`
    );
    return null;
  }
};

interface SaidaRequest {
  ticketId: number;
  companyId: number;
  /** Onde o card ESTAVA. `null` quando ele não estava em coluna nenhuma. */
  colunaAnterior?: { name?: string; manterAgentePausado?: boolean | null } | null;
  /** Onde ele ficou. `null` quando saiu do funil. */
  colunaDestino?: { name?: string; manterAgentePausado?: boolean | null } | null;
}

/**
 * Solta o agente quando o card SAI de uma coluna travada.
 *
 * Só dispara quando a origem travava e o destino não trava — mover de uma
 * coluna travada para outra travada mantém a trava, que é a leitura óbvia de
 * duas etapas humanas em sequência.
 *
 * Chamada DEPOIS de o vínculo novo estar gravado, e a ordem é o ponto: o
 * `agent.resume` passa pela mesma guarda de `DispatchAutomationWebhook`, que
 * consulta a coluna ATUAL do card. Disparando antes, a guarda ainda veria a
 * coluna travada e engoliria a própria retomada.
 *
 * **NUNCA rejeita**, e a garantia mora aqui e não em quem chama. Os dois
 * chamadores a disparam SEM `await` — falar com o agente não pode segurar o
 * arrastar do card —, e uma promessa flutuante que rejeita **derruba o
 * processo do Node**. Deixar o `catch` para cada chamador é o tipo de
 * obrigação que o terceiro esquece.
 */
export const retomarAgenteAoSairDaColuna = async ({
  ticketId,
  companyId,
  colunaAnterior,
  colunaDestino
}: SaidaRequest): Promise<boolean> => {
  if (!colunaTravaOAgente(colunaAnterior)) return false;
  if (colunaTravaOAgente(colunaDestino)) return false;

  try {
    // Import tardio porque o ciclo é real: este módulo chama o
    // `ControlarAgenteDeIaService`, que despacha pelo
    // `DispatchAutomationWebhook`, que consulta `agenteTravadoPelaColuna` aqui.
    // No topo, um dos três nasceria `undefined` conforme a ordem de carga.
    const ControlarAgenteDeIaService = (
      await import("./ControlarAgenteDeIaService")
    ).default;

    const r = await ControlarAgenteDeIaService({
      ticketId,
      companyId,
      acao: "retomar",
      automacao: `saída da coluna "${colunaAnterior?.name ?? "?"}"`,
      // `toStep` é onde o card está AGORA. É por ele que o agente reconhece o
      // motivo da pausa e importa a fala do atendente antes de voltar a falar —
      // sem isso o robô reassume a negociação sem saber que preço foi dado.
      coluna: colunaDestino?.name ?? null
    });

    return r.despachado;
  } catch (erro: any) {
    logger.warn(
      `[travaDoAgente] o ticket ${ticketId} saiu da coluna "${colunaAnterior?.name ??
        "?"}" e o agente NÃO foi retomado (empresa ${companyId}): ${erro?.message ||
        erro}`
    );
    return false;
  }
};

export default ticketsComAgenteTravado;
