import { Op } from "sequelize";
import Task from "../../models/Task";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import { destinatarioDoAviso, instanteDoAviso } from "../../helpers/tarefa";
import {
  lerRecorrencia,
  ocorrenciaVigente
} from "../../helpers/recorrenciaDaTarefa";
import { INCLUDES_DA_TAREFA } from "./comum";

/** Teto por rodada: um deploy que ficou horas fora não pode virar rajada. */
const TETO_POR_RODADA = 200;

/**
 * O aviso da tarefa: chegou a hora (`notifyAt`), o responsável vê a faixa no
 * painel — e a notificação do sistema, se a aba estiver em segundo plano.
 *
 * Roda de minuto em minuto pelo `tarefaMonitor`. A cada rodada:
 *
 * 1. pega as pendentes com `notifyAt <= agora` e `notifiedAt` nulo;
 * 2. **marca `notifiedAt` ANTES de emitir** — é o que impede a mesma tarefa
 *    de apitar de novo no minuto seguinte, e vale mesmo que o socket falhe:
 *    um aviso perdido custa a pessoa olhar a aba Tarefas (onde a vencida
 *    está em vermelho); um aviso repetido a cada minuto vira ruído que se
 *    aprende a ignorar, e aí não serve nem quando importa;
 * 3. emite para a sala `user-<id>` do destinatário — nunca para o canal da
 *    empresa: o payload leva o nome do contato.
 *
 * Quem não está com o painel aberto na hora NÃO recebe nada depois — o aviso
 * é ao vivo, como o de atribuição. O que fica é a tarefa vencida na aba e o
 * contador no menu.
 */
/**
 * Anda as recorrentes que ninguém concluiu: se o aviso da PRÓXIMA ocorrência
 * já chegou, a da vez ficou para trás. Sem isto o lembrete "todo dia às 17h"
 * apitaria uma vez, ficaria vencido para sempre e nunca mais apitaria — que
 * é justamente o dia em que a equipe esqueceu.
 *
 * Só olha recorrentes com prazo no passado: são poucas linhas, e a consulta
 * roda de minuto em minuto. A gravação é condicional ao prazo antigo — dois
 * backends na mesma rodada (deploy start-first) não andam a tarefa duas vezes.
 */
export const AndarRecorrentesAtrasadas = async (
  agora: Date = new Date()
): Promise<number> => {
  const atrasadas = await Task.findAll({
    where: {
      status: "pendente",
      recurrence: { [Op.ne]: null },
      dueAt: { [Op.lt]: agora }
    },
    attributes: ["id", "dueAt", "remindMinutesBefore", "recurrence"],
    limit: TETO_POR_RODADA
  });

  let andaram = 0;
  for (const t of atrasadas) {
    const rec = lerRecorrencia(t.recurrence, t.dueAt);
    if (!rec || rec === "invalida" || !t.dueAt) continue;
    const nova = ocorrenciaVigente(rec, t.dueAt, t.remindMinutesBefore, agora);
    if (!nova) continue;
    const [n] = await Task.update(
      {
        dueAt: nova,
        notifyAt: instanteDoAviso(nova, t.remindMinutesBefore),
        notifiedAt: null
      },
      { where: { id: t.id, dueAt: t.dueAt } }
    );
    andaram += n;
  }
  return andaram;
};

const AvisarTarefasVencendoService = async (
  agora: Date = new Date()
): Promise<{ avisadas: number; semDestinatario: number }> => {
  try {
    await AndarRecorrentesAtrasadas(agora);
  } catch (e: any) {
    // Falhar ao andar não pode impedir os avisos das tarefas únicas.
    logger.warn(`[tarefa] recorrentes não andaram: ${e?.message || e}`);
  }

  const vencendo = await Task.findAll({
    where: {
      status: "pendente",
      notifiedAt: null,
      notifyAt: { [Op.lte]: agora }
    },
    include: INCLUDES_DA_TAREFA,
    order: [["notifyAt", "ASC"]],
    limit: TETO_POR_RODADA
  });

  if (!vencendo.length) return { avisadas: 0, semDestinatario: 0 };

  let avisadas = 0;
  let semDestinatario = 0;

  for (const tarefa of vencendo) {
    // Condicional: se dois processos rodarem a mesma rodada (deploy
    // start-first tem dois backends por ~30 s), só o primeiro a marcar avisa.
    const [marcadas] = await Task.update(
      { notifiedAt: agora },
      { where: { id: tarefa.id, notifiedAt: null } }
    );
    if (!marcadas) continue;

    const destinatario = destinatarioDoAviso(tarefa);
    if (!destinatario) {
      semDestinatario += 1;
      continue;
    }

    const ticket: any = (tarefa as any).ticket;
    const contato: any = ticket?.contact || (tarefa as any).contact;
    const payload = {
      taskId: tarefa.id,
      title: tarefa.title,
      description: tarefa.description,
      dueAt: tarefa.dueAt,
      ticketId: ticket?.id ?? null,
      uuid: ticket?.uuid ?? null,
      contactName: contato?.name ?? null
    };

    try {
      const io = getIO();
      io.to(`user-${destinatario}`).emit(
        `company-${tarefa.companyId}-taskDue`,
        payload
      );
      avisadas += 1;
    } catch (e: any) {
      logger.warn(
        `[tarefa] aviso da tarefa ${tarefa.id} não saiu: ${e?.message || e}`
      );
    }
  }

  logger.info(
    `[tarefa] rodada: ${avisadas} aviso(s) enviado(s), ${semDestinatario} sem destinatário`
  );
  return { avisadas, semDestinatario };
};

export default AvisarTarefasVencendoService;
