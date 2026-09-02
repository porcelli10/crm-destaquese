import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelRun from "../../models/MessageFunnelRun";
import MessageFunnelStep from "../../models/MessageFunnelStep";
import funilQueue from "../../libs/funilQueue";
import { alcancaContato, atrasoEmMs } from "../../helpers/canaisDaCampanha";
import { logger } from "../../utils/logger";

export interface PassoNaFila {
  runId: number;
  stepId: number;
  companyId: number;
  ticketId: number;
}

/**
 * Põe os passos de um funil na fila para UM atendimento.
 *
 * ## Um job por passo, e não um `sleep`
 *
 * O `case "delay"` da automação segura o processo e tem teto de 5 minutos —
 * serve para separar duas mensagens por alguns segundos e nada mais. "Manda o
 * SMS daqui a duas horas" prenderia um worker por duas horas. Aqui cada passo
 * vira um job com `delay` próprio, que é como a campanha multicanal já escalona
 * os canais dela; a diferença é o alvo — lá é uma lista, aqui é um contato.
 *
 * Todos os passos são enfileirados DE UMA VEZ, cada um com o atraso contado do
 * início. Enfileirar o passo N+1 só quando o N sair faria um passo que falha
 * travar o resto da sequência para sempre.
 *
 * NUNCA lança: roda no meio da fila de ações da automação, entre mandar
 * template e mover card. Um erro ao AGENDAR não pode derrubar o que já
 * aconteceu nem a ação seguinte.
 */
const AgendarFunilService = async ({
  companyId,
  ticket,
  tagId,
  funnelId,
  automacao
}: {
  companyId: number;
  ticket: any;
  tagId?: number | null;
  funnelId: number;
  automacao?: string | null;
}): Promise<number> => {
  try {
    const funil = await MessageFunnel.findOne({
      where: { id: funnelId, companyId },
      include: [{ model: MessageFunnelStep, as: "steps" }]
    });

    if (!funil) {
      logger.warn(
        `[funil] automação ${automacao || "?"} aponta para o funil ${funnelId}, que não existe nesta empresa`
      );
      return 0;
    }

    if (!funil.active) {
      logger.info(`[funil] "${funil.name}" está desligado — nada agendado`);
      return 0;
    }

    const passos = (funil.steps || [])
      .filter(p => p.active)
      .sort((a, b) => a.position - b.position);

    if (!passos.length) {
      logger.warn(`[funil] "${funil.name}" não tem passo ativo nenhum`);
      return 0;
    }

    /*
     * O mesmo funil não recomeça enquanto o anterior anda.
     *
     * Um card arrastado para fora e de volta dispararia a sequência duas vezes,
     * e o cliente receberia tudo em dobro — com os dois conjuntos de jobs já na
     * fila e nenhuma forma de saber qual cancelar. Mesma régua do recebível da
     * O.S., que também é "uma vez por acontecimento".
     */
    const andando = await MessageFunnelRun.findOne({
      where: { ticketId: ticket.id, funnelId: funil.id, status: "andando" }
    });

    if (andando) {
      logger.info(
        `[funil] "${funil.name}" já está andando no ticket ${ticket.id} (execução ${andando.id}) — não reagendado`
      );
      return 0;
    }

    const execucao = await MessageFunnelRun.create({
      companyId,
      funnelId: funil.id,
      // Fotografia: sobrevive ao funil renomeado ou apagado.
      funnelName: funil.name,
      ticketId: ticket.id,
      tagId: tagId ?? null,
      status: "andando",
      startedAt: new Date()
    } as any);

    let agendados = 0;

    for (const passo of passos) {
      /*
       * O contato que o canal não alcança é pulado no AGENDAMENTO, e não na
       * hora de disparar: sem isso a fila carregaria um passo que só existe
       * para falhar duas horas depois, e o log diria "sem e-mail" quando o que
       * houve foi ninguém nunca ter cadastrado um.
       */
      if (!alcancaContato(passo.channel, ticket?.contact || {})) {
        logger.info(
          `[funil] passo ${passo.position} (${passo.channel}) pulado: o contato do ticket ${ticket.id} não tem esse dado`
        );
        continue;
      }

      await funilQueue.add(
        "PassoDoFunil",
        {
          runId: execucao.id,
          stepId: passo.id,
          companyId,
          ticketId: ticket.id
        } as PassoNaFila,
        {
          delay: atrasoEmMs({ delayMinutes: passo.delayMinutes } as any),
          removeOnComplete: true
        }
      );

      agendados += 1;
    }

    if (!agendados) {
      /*
       * Nenhum passo alcança este contato: a execução termina aqui, e termina
       * DIZENDO isso. Deixá-la "andando" para sempre encheria a tela de
       * sequências que nunca vão sair, sem nada explicando por quê.
       */
      await execucao.update({
        status: "parado",
        stoppedReason: "o contato não tem os dados dos canais deste funil",
        finishedAt: new Date()
      });

      logger.warn(
        `[funil] "${funil.name}" não agendou passo nenhum no ticket ${ticket.id}`
      );
      return 0;
    }

    logger.info(
      `[funil] "${funil.name}" agendado no ticket ${ticket.id}: ${agendados} de ${passos.length} passo(s) — execução ${execucao.id}`
    );

    return agendados;
  } catch (err: any) {
    logger.error(`[funil] falha ao agendar: ${err.message}`);
    return 0;
  }
};

export default AgendarFunilService;
