import { Op, literal } from "sequelize";
import { pipelinePadrao, raiaDoFunil } from "../PipelineServices/ResolverPipelineService";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import KanbanAutomation from "../../models/KanbanAutomation";
import TicketTag from "../../models/TicketTag";
import Ticket from "../../models/Ticket";
import TicketCustomField from "../../models/TicketCustomField";
import Tag from "../../models/Tag";
import RunEnterAutomationsService, { parseJson } from "./RunEnterAutomationsService";
import ExecuteAutomationActionsService from "./ExecuteAutomationActionsService";
import { adiarParaExpediente } from "./AdiarParaExpedienteService";
import {
  HorarioDoGatilho,
  horarioDoGatilho,
  horarioPorExtenso,
  janelaDoAlerta,
  janelaPorHorario,
  prazoEmMinutos,
  prazoPorExtenso
} from "./prazoDaColuna";

/**
 * Teto de cards por automação, por rodada.
 *
 * Com a janela do `alertaValidoDesde` o passivo não entra, então na prática
 * uma rodada alcança um punhado de cards. O teto é a rede para o dia em que
 * alguém apagar a data ou mexer no relógio do servidor: são POPUPS na tela de
 * uma pessoa, e uma leva de centenas não é aviso, é paralisia.
 */
const TETO_POR_RODADA = 50;

/**
 * Os cards que ESTOURARAM o prazo nesta coluna, e só eles.
 *
 * A consulta é uma só, com o corte de data no banco — e isso não é estilo. A
 * versão anterior trazia TODOS os `TicketTags` daquela coluna para dentro do
 * Node e só então filtrava: com 15.090 cards em colunas e o job passando de 5
 * em 5 minutos, seria a tabela inteira na memória a cada passada, para quase
 * sempre não fazer nada.
 *
 * `required: true` no include: sem ele o JOIN vira LEFT e a consulta devolve
 * linha de card que não existe mais — a mesma armadilha já anotada no
 * `AgenteTravadoPelaColunaService`.
 *
 * ## O card FECHADO conta, e isso foi medido
 *
 * A primeira versão filtrava `status IN ('open','pending')`, copiando o
 * retroativo e o recorrente. **Estava errado aqui**, e o primeiro teste real
 * caiu exatamente nisso: o card movido para a coluna Suporte era de um
 * atendimento `closed`, e o alerta nunca saía.
 *
 * Medido em 2026-09-25, nas colunas de Kanban:
 *
 * | status | cards na coluna | entraram em 7 dias |
 * |---|---|---|
 * | **closed** | **1.580 (49%)** | **434** |
 * | pending | 892 | 383 |
 * | open | 744 | 309 |
 *
 * Metade do quadro, e a metade que MAIS se move. Não é anomalia: o lead criado
 * pela API (`/api/kanban/card`) e pela roleta **nasce `closed` de propósito** —
 * quem preencheu um formulário não está esperando resposta —, e um negócio
 * segue no funil muito depois de o atendimento ser encerrado. No Kanban, um
 * card fechado é um card.
 *
 * O que torna isso seguro é a JANELA: só alerta quem estoura o prazo depois de
 * a regra valer, então os 1.580 parados há meses não disparam nada. O
 * retroativo continua excluindo fechados, e com razão — lá não há janela, e
 * seriam 5.502 templates cobrados de uma vez só na IBTECH.
 */
const cardsQueEstouraram = async (
  tagId: number,
  companyId: number,
  prazo: number | HorarioDoGatilho,
  valeDesde: Date
): Promise<{ ticket: Ticket; entrouEm: Date }[]> => {
  // Prazo em minutos ou horário fixo ("no dia seguinte às 08:00"): os dois
  // viram uma janela de ENTRADA na coluna, e o resto é igual.
  const { entrouAte, entrouDepoisDe } =
    typeof prazo === "number"
      ? janelaDoAlerta(prazo, valeDesde)
      : janelaPorHorario(prazo, valeDesde);

  const linhas = await TicketTag.findAll({
    where: {
      tagId,
      createdAt: { [Op.lte]: entrouAte, [Op.gte]: entrouDepoisDe }
    },
    include: [
      {
        model: Ticket,
        as: "ticket",
        required: true,
        where: { companyId, isGroup: false }
      }
    ],
    order: [["createdAt", "ASC"]],
    limit: TETO_POR_RODADA
  });

  return linhas
    .filter(l => l.ticket)
    .map(l => ({ ticket: l.ticket, entrouEm: l.createdAt }));
};

/*
 * Tickets cuja CONVERSA está parada há X — a régua antiga, que continua certa
 * para o gatilho "Sem Interação". `Ticket.updatedAt` muda a cada mensagem,
 * aceite ou edição: é inatividade, não tempo de etapa.
 *
 * Aqui o encerrado FICA DE FORA, ao contrário do gatilho de tempo na coluna
 * logo acima, e a diferença não é descuido: este gatilho fala da CONVERSA, e
 * conversa encerrada não tem interação a esperar. Ele também não tem janela —
 * incluir fechados faria a primeira rodada alcançar os 1.580 cards parados de
 * uma vez.
 *
 * ## "Incluir atendimentos finalizados" (2026-11-27) — opção do gatilho, desligada por padrão
 *
 * Coluna de cadência (funil de mensagem que recomeça) perde o lead que
 * RESPONDE e depois tem o atendimento finalizado: o funil para ("fechado depois
 * da resposta"), este gatilho ignorava o fechado, e o card ficava na coluna
 * sem cadência nenhuma. Medido em 60 dias: 531 execuções de funil paradas por
 * resposta/fechamento com o card ainda na mesma coluna 14+ dias depois, em 13
 * empresas. Com `includeClosed` no gatilho, o finalizado entra — mas só o que
 * COMPLETA o prazo depois de a regra valer (`valeDesde`, o mesmo
 * `alertaValidoDesde` do "Tempo na Coluna"): o passivo, que já estava parado
 * além do prazo quando a opção foi ligada, continua quieto.
 */
const semInteracaoNaColuna = async (
  tagId: number,
  companyId: number,
  prazoMinutos: number,
  finalizados: { valeDesde: Date } | null = null
): Promise<Ticket[]> => {
  const corte = new Date(Date.now() - prazoMinutos * 60 * 1000);

  if (finalizados) {
    // finalizado só entra se o prazo dele vence DEPOIS de a regra valer
    const piso = new Date(finalizados.valeDesde.getTime() - prazoMinutos * 60 * 1000);
    const linhas = await TicketTag.findAll({
      where: { tagId },
      include: [
        {
          model: Ticket,
          as: "ticket",
          required: true,
          where: {
            companyId,
            isGroup: false,
            [Op.or]: [
              { status: { [Op.or]: ["open", "pending"] }, updatedAt: { [Op.lt]: corte } },
              { status: "closed", updatedAt: { [Op.lt]: corte, [Op.gte]: piso } }
            ]
          } as any
        }
      ],
      limit: TETO_POR_RODADA
    });
    return linhas.filter(l => l.ticket).map(l => l.ticket);
  }

  const linhas = await TicketTag.findAll({
    where: { tagId },
    include: [
      {
        model: Ticket,
        as: "ticket",
        required: true,
        where: {
          companyId,
          status: { [Op.or]: ["open", "pending"] },
          isGroup: false,
          updatedAt: { [Op.lt]: corte }
        }
      }
    ],
    limit: TETO_POR_RODADA
  });

  return linhas.filter(l => l.ticket).map(l => l.ticket);
};

/*
 * "Sem Interação" na raia "Em aberto" (automação com `tagId` nulo).
 *
 * A raia não tem linha em `TicketTags`: o card dela é o do funil SEM nenhuma
 * coluna de Kanban. Mesma régua do quadro (`ListTicketsServiceKanban`): funil
 * do card, com nulo = o padrão da empresa, e `importedHistory` fora — senão o
 * histórico importado, que o quadro esconde, seria encerrado por aqui.
 *
 * Só "Sem Interação": "Tempo na Coluna" precisa do carimbo de entrada, que a
 * raia não tem.
 */
const semInteracaoNaRaia = async (
  pipelineId: number,
  companyId: number,
  prazoMinutos: number
): Promise<Ticket[]> => {
  const corte = new Date(Date.now() - prazoMinutos * 60 * 1000);
  const padrao = await pipelinePadrao(companyId);
  const doFunil =
    padrao?.id === pipelineId
      ? { [Op.or]: [{ pipelineId }, { pipelineId: null }] }
      : { pipelineId };

  return Ticket.findAll({
    where: {
      companyId,
      status: { [Op.or]: ["open", "pending"] },
      isGroup: false,
      importedHistory: false,
      updatedAt: { [Op.lt]: corte },
      ...doFunil,
      [Op.and]: [
        literal(
          `NOT EXISTS (SELECT 1 FROM "TicketTags" tt JOIN "Tags" tg ON tg.id = tt."tagId"
            WHERE tt."ticketId" = "Ticket"."id" AND tg.kanban = 1)`
        )
      ]
    } as any,
    order: [["updatedAt", "ASC"]],
    limit: TETO_POR_RODADA
  });
};

/**
 * Já alertamos este card por esta automação?
 *
 * O marcador é um campo oculto (`_kbauto_<id>`) e guarda **qual entrada na
 * coluna** foi alertada — o `TicketTags.createdAt`, não a hora do alerta.
 *
 * É o que faz a régua certa acontecer sozinha: card que SAI da coluna e VOLTA
 * ganha um `createdAt` novo, e volta a poder alertar; card que fica parado
 * alerta uma vez só. A régua anterior comparava com `Ticket.updatedAt`, e nela
 * qualquer mensagem do cliente fazia o alerta sair de novo — num card parado
 * numa etapa, exatamente o que mais recebe mensagem.
 */
export const jaAlertou = async (
  automationId: number,
  ticket: Ticket,
  entrouEm: Date,
  companyId: number
): Promise<boolean> => {
  const marca = await TicketCustomField.findOne({
    where: { ticketId: ticket.id, name: `_kbauto_${automationId}` }
  });

  const entrada = new Date(entrouEm).toISOString();

  if (marca) {
    if (marca.value === entrada) return true;
    await marca.update({ value: entrada });
    return false;
  }

  await TicketCustomField.create({
    ticketId: ticket.id,
    companyId,
    name: `_kbauto_${automationId}`,
    value: entrada
  } as any);

  return false;
};

/** A régua antiga, para o gatilho de inatividade: marca a HORA da execução. */
const jaRodouPorInatividade = async (
  automationId: number,
  ticket: Ticket,
  companyId: number
): Promise<boolean> => {
  const marca = await TicketCustomField.findOne({
    where: { ticketId: ticket.id, name: `_kbauto_${automationId}` }
  });
  if (marca && new Date(marca.value) > new Date(ticket.updatedAt)) return true;

  const agora = new Date().toISOString();
  if (marca) {
    await marca.update({ value: agora });
  } else {
    await TicketCustomField.create({
      ticketId: ticket.id,
      companyId,
      name: `_kbauto_${automationId}`,
      value: agora
    } as any);
  }
  return false;
};

/**
 * As automações por TEMPO: "card parado X na coluna" e "sem interação há X".
 *
 * Rodado pelo monitor Bull. Best-effort: uma automação que falha não derruba
 * as outras.
 *
 * ## Os dois gatilhos mediam a mesma coisa, e o rótulo mentia
 *
 * Até 2026-09-25 os dois cortavam por `Ticket.updatedAt` e a unidade era DIAS.
 * "Tempo na Coluna" passou a medir o tempo na coluna de verdade
 * (`TicketTags.createdAt`), que é o que o nome sempre prometeu e o que um
 * alerta de SLA precisa. Trocar foi seguro porque **ninguém usava**: zero das
 * 106 automações ativas, e zero marcadores no banco.
 */
const RunIdleAutomationsService = async (): Promise<void> => {
  /*
   * A Tag vem junto porque o aviso de painel escreve o NOME da coluna ("Maria
   * está há 2h em Orçamento"). Sem ela o alerta diria só "Card parado", que é
   * a metade menos útil — e uma consulta por automação seria uma ida ao banco
   * a cada passada do job.
   */
  const automations = await KanbanAutomation.findAll({
    where: { active: true },
    include: [{ model: Tag, as: "tag", attributes: ["id", "name"], required: false }]
  });

  for (const auto of automations) {
    try {
      const triggers = parseJson(auto.triggers);

      // ---- Schema novo: gatilhos idle_column / no_interaction ----
      if (Array.isArray(triggers)) {
        const gatilho = triggers.find(
          (t: any) =>
            t && (t.type === "idle_column" || t.type === "no_interaction")
        );
        if (!gatilho) continue;

        // Horário fixo só existe no "Tempo na Coluna"; com ele, o prazo em
        // minutos não é lido.
        const horario =
          gatilho.type === "idle_column" ? horarioDoGatilho(gatilho) : null;
        const prazo = horario ? null : prazoEmMinutos(gatilho);
        const prazoTexto = horario
          ? horarioPorExtenso(horario)
          : prazo
          ? prazoPorExtenso(prazo)
          : "";
        if (!horario && !prazo) {
          logger.warn(
            `[kanban-tempo] automação ${auto.id} ("${auto.name}") tem prazo inválido; nada será disparado`
          );
          continue;
        }

        const actions = parseJson(auto.actions) || [];
        if (!actions.length) continue;

        const porTempoNaColuna = gatilho.type === "idle_column";

        /*
         * Sem `tagId` o alvo é a raia "Em aberto", que não tem linha em
         * `TicketTags`: não há carimbo de entrada para "Tempo na Coluna".
         * "Sem Interação" mede o atendimento, e esse vale na raia.
         */
        if (!auto.tagId && (porTempoNaColuna || !auto.pipelineId)) continue;

        if (porTempoNaColuna) {
          /*
           * A janela que mantém o passivo quieto. Nulo não existe na prática
           * (a migration carimbou as 106), e cai no `updatedAt` da automação
           * em vez de num caso especial.
           */
          const valeDesde = auto.alertaValidoDesde
            ? new Date(auto.alertaValidoDesde)
            : new Date(auto.updatedAt);

          const cards = await cardsQueEstouraram(
            auto.tagId,
            auto.companyId,
            (horario ?? prazo) as number | HorarioDoGatilho,
            valeDesde
          );

          for (const { ticket, entrouEm } of cards) {
            if (await jaAlertou(auto.id, ticket, entrouEm, auto.companyId)) {
              continue;
            }
            if (
              await adiarParaExpediente({
                auto,
                ticketId: ticket.id,
                companyId: auto.companyId,
                event: "idle"
              })
            ) {
              continue;
            }
            await ExecuteAutomationActionsService(
              actions,
              ticket.id,
              auto.companyId,
              {
                automacao: auto.name,
                coluna: (auto as any).tag?.name ?? null,
                prazo: prazoTexto,
                // Sem estes três a execução não entra na gaveta — e é lá que
                // se responde "por que este cliente recebeu isso?". O caminho
                // por tempo nunca os passou; ninguém notou porque ele nunca
                // rodou em produção.
                automationId: auto.id,
                tagId: auto.tagId,
                event: "idle"
              }
            );
          }

          if (cards.length) {
            logger.info(
              `[kanban-tempo] automação ${auto.id} ("${auto.name}"): ${cards.length} card(s) passaram de ${prazoTexto} na coluna`
            );
          }
          continue;
        }

        const raia = !auto.tagId;
        const parados = raia
          ? await semInteracaoNaRaia(auto.pipelineId, auto.companyId, prazo as number)
          : await semInteracaoNaColuna(
              auto.tagId,
              auto.companyId,
              prazo as number,
              gatilho.includeClosed === true
                ? {
                    valeDesde: auto.alertaValidoDesde
                      ? new Date(auto.alertaValidoDesde)
                      : new Date(auto.updatedAt)
                  }
                : null
            );
        const nomeDaRaia = raia
          ? (await raiaDoFunil(auto.companyId, auto.pipelineId))?.nome ?? null
          : null;

        for (const ticket of parados) {
          if (await jaRodouPorInatividade(auto.id, ticket, auto.companyId)) {
            continue;
          }
          if (
            await adiarParaExpediente({
              auto,
              ticketId: ticket.id,
              companyId: auto.companyId,
              event: "idle"
            })
          ) {
            continue;
          }
          await ExecuteAutomationActionsService(
            actions,
            ticket.id,
            auto.companyId,
            {
              automacao: auto.name,
              coluna: (auto as any).tag?.name ?? nomeDaRaia,
              prazo: prazoTexto,
              automationId: auto.id,
              tagId: auto.tagId,
              event: "idle"
            }
          );
        }
        if (parados.length) {
          logger.info(
            `[kanban-tempo] automação ${auto.id} ("${auto.name}"): ${parados.length} atendimento(s) sem interação há ${prazoTexto}`
          );
        }
        continue;
      }

      // ---- Legado: trigger "idle" + action "move" ----
      if (auto.trigger === "idle" && auto.action === "move") {
        const config = parseJson(auto.config) || {};
        const idleDays = Number(config.idleDays);
        const targetTagId = Number(config.targetTagId);
        if (!idleDays || !targetTagId || targetTagId === auto.tagId) continue;

        const tickets = await semInteracaoNaColuna(
          auto.tagId,
          auto.companyId,
          idleDays * 1440
        );

        for (const ticket of tickets) {
          await TicketTag.destroy({
            where: { ticketId: ticket.id, tagId: auto.tagId }
          });
          const exists = await TicketTag.findOne({
            where: { ticketId: ticket.id, tagId: targetTagId }
          });
          if (!exists) {
            await TicketTag.create({
              ticketId: ticket.id,
              tagId: targetTagId
            } as any);
          }
          await RunEnterAutomationsService({
            ticketId: ticket.id,
            tagId: targetTagId,
            companyId: auto.companyId
          });
        }
      }
    } catch (err: any) {
      Sentry.captureException(err);
      logger.error(
        `KanbanAutomation idle (auto ${auto.id}) falhou: ${err?.message || err}`
      );
    }
  }
};

export default RunIdleAutomationsService;
