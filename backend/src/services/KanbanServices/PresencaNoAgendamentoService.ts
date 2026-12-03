import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Setting from "../../models/Setting";
import Tag from "../../models/Tag";
import TicketCustomField from "../../models/TicketCustomField";
import TicketEvent from "../../models/TicketEvent";
import User from "../../models/User";
import { logger } from "../../utils/logger";
import {
  CHAVE_PRESENCA,
  CHAVE_PRESENCA_DESDE,
  CHAVE_PRESENCA_MINUTOS,
  CHAVE_PRESENCA_OPCOES,
  MARCADOR_AVISO,
  acharOpcaoDaPresenca,
  lerOpcoesDaPresenca,
  acaoDaPresenca,
  ehColunaDeFalta,
  horaDoBrasil,
  limiteDaPresenca,
  toleranciaEmMinutos
} from "../../helpers/presencaNoAgendamento";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import EmitTicketUpdate from "../TicketServices/EmitTicketUpdate";
import SetTicketStageService from "../TicketServices/SetTicketStageService";
import AvisarNoPainelService from "../TicketServices/AvisarNoPainelService";
import {
  CardEmAgendamento,
  PresencaRegistrada,
  cardsEmAgendamento,
  lerSetting,
  presencasDosCards
} from "./PresencaNoAgendamentoLeitura";

export { presencaDosCards } from "./PresencaNoAgendamentoLeitura";

/**
 * Presença no agendamento (2026-12-02). A régua mora em
 * `helpers/presencaNoAgendamento`; aqui o que fala com o banco.
 *
 * - `registrarPresenca`: o botão do card. Grava um evento
 *   `attendance_confirmed` na linha do tempo — sem tabela nova — e NÃO move o
 *   card (decisão do Fabio).
 * - `presencaDosCards`: o que o quadro precisa para desenhar o botão.
 * - `VerificarPresencaNoAgendamento`: o job de 5 em 5 minutos — avisa 30 min
 *   antes e, vencido o prazo, move o card para a coluna de falta pelo
 *   `SetTicketStageService` (a mesma troca do arrastar, com linha do tempo e
 *   automação "ao entrar" — que é o funil Reagendamento).
 *
 * ## O que conta como presença
 *
 * 1. o evento `attendance_confirmed` registrado depois de o card entrar na
 *    coluna e depois da última gravação do campo "Data de agendamento" (um
 *    reagendamento pede presença nova);
 * 2. uma O.S. do contato aberta POR UMA PESSOA a partir de 3 horas antes do
 *    horário. O.S. criada pela automação ("criar a O.S. ao agendar") tem
 *    `userId` nulo e não conta — ela nasce no agendamento, não na chegada.
 *
 * Card que já saiu da coluna de agendamento não é tocado: movê-lo já resolveu.
 */

const TETO_POR_RODADA = 50;

/**
 * O botão "Registrar presença". Idempotente: a segunda vez devolve a primeira.
 *
 * Com opções configuradas (`presencaAgendamentoOpcoes`), a escolha é
 * obrigatória: o nome vai para a linha do tempo e, se a opção tiver coluna, o
 * card vai para ela pelo `SetTicketStageService` (a troca do arrastar, com
 * automação "ao entrar"). A coluna é conferida ANTES de gravar: escolhida e
 * apagada depois, nada é registrado e a tela diz por quê.
 */
export const registrarPresenca = async ({
  ticketId,
  companyId,
  userId,
  opcao
}: {
  ticketId: number;
  companyId: number;
  userId: number;
  opcao?: string | null;
}): Promise<PresencaRegistrada & { movidoPara?: string | null }> => {
  const [card] = await cardsEmAgendamento(companyId, [ticketId]);
  if (!card) throw new AppError("ERR_PRESENCA_FORA_DO_AGENDAMENTO", 400);

  const jaTem = (await presencasDosCards([card])).get(ticketId);
  if (jaTem?.via === "botao") return jaTem;

  const opcoes = lerOpcoesDaPresenca(await lerSetting(companyId, CHAVE_PRESENCA_OPCOES));
  let escolhida = null as ReturnType<typeof acharOpcaoDaPresenca>;
  let destino: Tag | null = null;
  if (opcoes.length) {
    escolhida = acharOpcaoDaPresenca(opcoes, opcao);
    if (!escolhida) throw new AppError("Escolha o resultado da visita.", 400);
    if (escolhida.destino && escolhida.destino !== card.tag.id) {
      destino = await Tag.findOne({
        where: { id: escolhida.destino, companyId, kanban: 1 },
        attributes: ["id", "name"]
      });
      if (!destino) {
        throw new AppError(
          `A coluna da opção "${escolhida.nome}" não existe mais. Ajuste em Configurações › Opções › Kanban.`,
          400
        );
      }
    }
  }

  const evento = await RegistrarEventoDoTicketService({
    ticketId,
    companyId,
    type: "attendance_confirmed",
    userId,
    payload: {
      horario: card.textoDoHorario,
      coluna: card.tag.name,
      ...(escolhida ? { resultado: escolhida.nome } : {}),
      ...(destino ? { paraColuna: destino.name } : {})
    }
  });
  if (!evento) throw new AppError("ERR_PRESENCA_NAO_GRAVADA", 500);

  let movidoPara: string | null = null;
  if (destino) {
    try {
      await SetTicketStageService({ ticketId, tagId: destino.id, companyId, actionUserId: userId });
      movidoPara = destino.name;
    } catch (err: any) {
      logger.warn(`[presenca] ticket ${ticketId}: presença registrada, mas o card não foi para "${destino.name}": ${err?.message}`);
    }
  }

  await EmitTicketUpdate(ticketId, companyId);
  return {
    em: evento.createdAt,
    por: (evento as any).user?.name ?? null,
    via: "botao",
    resultado: escolhida?.nome ?? null,
    movidoPara
  };
};

/**
 * Para onde o card vai sem presença: a coluna escolhida pela empresa para a
 * coluna dele, senão a coluna de falta do MESMO funil.
 */
const colunaDeFalta = async (
  companyId: number,
  origem: Tag,
  destinoId: number | null = null
): Promise<Tag | null> => {
  if (destinoId) {
    // Escolhida e apagada depois: não adivinha outra.
    return Tag.findOne({
      where: { id: destinoId, companyId, kanban: 1 },
      attributes: ["id", "name", "papel", "pipelineId"]
    });
  }
  const colunas = (await Tag.findAll({
    where: { companyId, kanban: 1, pipelineId: origem.pipelineId ?? null },
    attributes: ["id", "name", "papel", "pipelineId"],
    order: [["id", "ASC"]]
  })).filter(ehColunaDeFalta);
  return colunas.find(c => c.papel === "no_show") || colunas[0] || null;
};

/** Quem recebe o aviso: o dono do atendimento, senão os admins da empresa. */
const destinatariosDoAviso = async (card: CardEmAgendamento): Promise<number[]> => {
  if (card.userId) return [card.userId];
  const admins = await User.findAll({
    where: { companyId: card.companyId, profile: "admin" },
    attributes: ["id"]
  });
  return admins.map(u => u.id);
};

const gravarMarcadorDeAviso = async (card: CardEmAgendamento, valor: string) => {
  const existente = await TicketCustomField.findOne({
    where: { ticketId: card.ticketId, name: MARCADOR_AVISO }
  });
  if (existente) await existente.update({ value: valor });
  else
    await TicketCustomField.create({
      ticketId: card.ticketId,
      companyId: card.companyId,
      name: MARCADOR_AVISO,
      value: valor
    } as any);
};

const semDestinoAvisado = new Set<string>();

const verificarEmpresa = async (companyId: number, agora: Date): Promise<void> => {
  const desdeTexto = await lerSetting(companyId, CHAVE_PRESENCA_DESDE);
  const desde = desdeTexto ? new Date(desdeTexto) : null;
  if (!desde || Number.isNaN(desde.getTime())) {
    // Ligada sem a data (não deveria acontecer): começa a contar agora, nunca
    // no passado — senão o passivo inteiro seria movido.
    const [s, criada] = await Setting.findOrCreate({
      where: { companyId, key: CHAVE_PRESENCA_DESDE },
      defaults: { companyId, key: CHAVE_PRESENCA_DESDE, value: agora.toISOString() } as any
    });
    if (!criada) await s.update({ value: agora.toISOString() });
    return;
  }
  const tolerancia = toleranciaEmMinutos(await lerSetting(companyId, CHAVE_PRESENCA_MINUTOS));

  const cards = (await cardsEmAgendamento(companyId, undefined, agora)).filter(c => c.horario);
  if (!cards.length) return;
  const presencas = await presencasDosCards(cards);

  const marcadores = await TicketCustomField.findAll({
    where: { ticketId: { [Op.in]: cards.map(c => c.ticketId) }, name: MARCADOR_AVISO },
    attributes: ["ticketId", "value"]
  });
  const avisoPorTicket = new Map(marcadores.map(m => [m.ticketId, m.value]));

  let feitos = 0;
  for (const card of cards) {
    if (feitos >= TETO_POR_RODADA) break;
    const horario = card.horario as Date;
    const acao = acaoDaPresenca({
      horario,
      toleranciaMin: tolerancia,
      desde,
      agora,
      temPresenca: presencas.has(card.ticketId)
    });
    if (acao === "nada") continue;

    const limite = limiteDaPresenca(horario, tolerancia);
    const destino = await colunaDeFalta(companyId, card.tag, card.destinoId);
    if (!destino) {
      const chave = `${companyId}:${card.tag.id}`;
      if (!semDestinoAvisado.has(chave)) {
        semDestinoAvisado.add(chave);
        logger.warn(
          card.destinoId
            ? `[presenca] empresa ${companyId}: a coluna de destino escolhida para "${card.tag.name}" não existe mais — nada é movido`
            : `[presenca] empresa ${companyId}: a coluna "${card.tag.name}" não tem coluna de falta ("Não compareceu" ou papel no_show) no mesmo funil — nada é movido`
        );
      }
      continue;
    }

    if (acao === "avisar") {
      const chaveDoAviso = horario.toISOString();
      if (avisoPorTicket.get(card.ticketId) === chaveDoAviso) continue;
      await gravarMarcadorDeAviso(card, chaveDoAviso);
      await AvisarNoPainelService({
        ticketId: card.ticketId,
        companyId,
        userIds: await destinatariosDoAviso(card),
        coluna: card.tag.name,
        automacao: "Registro de presença",
        mensagem: `Horário às ${horaDoBrasil(horario)} sem presença registrada. Às ${horaDoBrasil(
          limite
        )} o card vai para "${destino.name}". Se o cliente veio, clique em Registrar presença no card.`
      });
      feitos += 1;
      continue;
    }

    // mover — confere a presença de novo: alguém pode ter apertado agora.
    const [fresco] = await cardsEmAgendamento(companyId, [card.ticketId], agora);
    if (!fresco || fresco.horario?.getTime() !== horario.getTime()) continue;
    if ((await presencasDosCards([fresco])).has(card.ticketId)) continue;

    try {
      await SetTicketStageService({
        ticketId: card.ticketId,
        tagId: destino.id,
        companyId,
        via: "automation"
      });
      await RegistrarEventoDoTicketService({
        ticketId: card.ticketId,
        companyId,
        type: "attendance_missed",
        payload: {
          horario: card.textoDoHorario,
          limite: horaDoBrasil(limite),
          deColuna: card.tag.name,
          paraColuna: destino.name
        }
      });
      logger.info(
        `[presenca] empresa ${companyId}: ticket ${card.ticketId} sem presença (horário ${card.textoDoHorario}) → "${destino.name}"`
      );
    } catch (err: any) {
      logger.warn(`[presenca] ticket ${card.ticketId} não foi movido: ${err?.message}`);
    }
    feitos += 1;
  }
};

/** O job: empresas com a opção ligada, em série e por id. Nunca lança. */
export const VerificarPresencaNoAgendamento = async (agora: Date = new Date()): Promise<void> => {
  try {
    const ligadas = await Setting.findAll({
      where: { key: CHAVE_PRESENCA, value: "enabled" },
      attributes: ["companyId"],
      order: [["companyId", "ASC"]]
    });
    for (const s of ligadas) {
      try {
        await verificarEmpresa(s.companyId, agora);
      } catch (err: any) {
        logger.warn(`[presenca] empresa ${s.companyId}: ${err?.message}`);
      }
    }
  } catch (err: any) {
    logger.error(`[presenca] job falhou: ${err?.message}`);
  }
};
