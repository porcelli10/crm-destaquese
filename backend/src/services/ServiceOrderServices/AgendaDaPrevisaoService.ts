import * as Sentry from "@sentry/node";

import ServiceOrder from "../../models/ServiceOrder";
import User from "../../models/User";
import { logger } from "../../utils/logger";
import { ShowLembretesService } from "./lembretesDaOs";
import {
  OsParaAgenda,
  decidirAgendaDaPrevisao,
  montarEventoDaPrevisao
} from "./agendaDaPrevisao";
import { AgendaParaEscritaService } from "../GoogleCalendarServices/tokenDoGoogle";
import {
  apagarEvento,
  atualizarEvento,
  criarEvento,
  eventoSumiuDaAgenda
} from "../GoogleCalendarServices/googleCalendarApi";

/**
 * O lado IO da previsão de entrega na agenda Google (regras em
 * `agendaDaPrevisao.ts`).
 *
 * ## Nunca derruba a O.S.
 *
 * Roda DEPOIS de a O.S. estar salva e fora do caminho da resposta
 * (`agendarAgendaDaPrevisao` não é aguardado por quem salva). Google fora do
 * ar, token revogado, agenda trocada: registra (log + Sentry) e segue. A O.S.
 * salva certo de qualquer jeito; o pior caso é o compromisso não aparecer.
 *
 * ## Uma de cada vez por O.S.
 *
 * Duas edições seguidas da mesma O.S. (trocar a data e logo depois o status)
 * disparariam dois processos que leem `agendaEventoId` vazio ao mesmo tempo e
 * criariam DOIS eventos. A fila por O.S. encadeia: o segundo só começa quando
 * o primeiro terminou, e relê a O.S. do banco — age sobre o estado de agora,
 * não sobre o do clique.
 */

const fila = new Map<number, Promise<void>>();

// "Sem agenda conectada" é o caso normal de quem ligou a opção e ainda não
// conectou: sem isto, cada O.S. salva escreveria a mesma linha no log.
const jaAvisado = new Set<string>();

const avisarUmaVez = (companyId: number, motivo: string): void => {
  const chave = `${companyId}:${motivo}`;
  if (jaAvisado.has(chave)) return;
  jaAvisado.add(chave);
  logger.info(
    `[O.S. agenda] empresa ${companyId}: previsão de entrega não vai para a agenda (${motivo})`
  );
};

/** Link para abrir a O.S. no CRM (pede login). Sem FRONTEND_URL, sem link. */
export const linkDaOsNoCrm = (id: number): string =>
  process.env.FRONTEND_URL
    ? `${process.env.FRONTEND_URL.replace(/\/+$/, "")}/service-orders?os=${id}`
    : "";

export interface SincronizarAgenda {
  companyId: number;
  serviceOrderId: number;
  /** A O.S. como estava ANTES de salvar (edição). Ausente na criação. */
  antes?: OsParaAgenda | null;
  /**
   * A O.S. foi apagada: o retrato tirado antes do `destroy` (o banco já não
   * tem a linha para reler).
   */
  excluida?: OsParaAgenda | null;
}

export const retratoDaOs = (os: ServiceOrder): OsParaAgenda => ({
  id: os.id,
  number: os.number,
  status: os.status,
  deliveryForecast: os.deliveryForecast,
  agendaEventoId: os.agendaEventoId,
  customerName: os.customerName,
  equipmentType: os.equipmentType,
  brand: os.brand,
  model: os.model,
  technicianId: os.technicianId
});

const nomeDoTecnico = async (technicianId?: number | null): Promise<string | null> => {
  if (!technicianId) return null;
  const tecnico = await User.findByPk(technicianId, { attributes: ["id", "name"] });
  return tecnico?.name || null;
};

const gravarEventoId = async (
  os: OsParaAgenda,
  companyId: number,
  agendaEventoId: string | null
): Promise<void> => {
  // UPDATE direto da coluna, sem passar pelo serviço de edição: não é uma
  // edição da O.S. (não mexe no histórico, não avisa cliente, não recalcula).
  await ServiceOrder.update({ agendaEventoId } as any, {
    where: { id: os.id, companyId }
  });
};

/** Faz o trabalho. Exportado para teste; o código de produção usa `agendarAgendaDaPrevisao`. */
export const SincronizarAgendaDaPrevisaoService = async ({
  companyId,
  serviceOrderId,
  antes,
  excluida
}: SincronizarAgenda): Promise<void> => {
  const { equipe } = await ShowLembretesService(companyId);
  const ligado = equipe.agendaDaPrevisao;

  let os: OsParaAgenda | null = excluida || null;
  if (!os) {
    const linha = await ServiceOrder.findOne({ where: { id: serviceOrderId, companyId } });
    if (!linha) return;
    os = retratoDaOs(linha);
  }

  const decisao = decidirAgendaDaPrevisao({ ligado, os, antes, excluida: Boolean(excluida) });
  if (decisao.acao === "nada") return;

  const agenda = await AgendaParaEscritaService(companyId);
  if (agenda.ok === false) {
    avisarUmaVez(companyId, agenda.motivo);
    return;
  }

  const { accessToken, calendarId, fuso } = agenda;

  if (decisao.acao === "apagar") {
    // 404/410 (já apagado na agenda) o `apagarEvento` trata como sucesso.
    await apagarEvento(accessToken, calendarId, decisao.eventoId);
    if (!excluida) await gravarEventoId(os, companyId, null);
    logger.info(`[O.S. ${os.id} agenda] compromisso ${decisao.eventoId} apagado`);
    return;
  }

  const evento = montarEventoDaPrevisao(
    os,
    decisao.dia,
    { tecnico: await nomeDoTecnico(os.technicianId), linkDoCrm: linkDaOsNoCrm(os.id) },
    { hora: equipe.agendaHora, fuso }
  );

  if (decisao.acao === "atualizar") {
    try {
      await atualizarEvento(accessToken, calendarId, decisao.eventoId, evento);
      logger.info(`[O.S. ${os.id} agenda] compromisso ${decisao.eventoId} atualizado para ${decisao.dia}`);
      return;
    } catch (err) {
      // Apagado à mão na agenda (ou a agenda da empresa foi trocada): o id
      // gravado não aponta para nada. A O.S. continua com previsão, então o
      // compromisso volta a existir — um novo. Outro erro sobe e é registrado.
      if (!eventoSumiuDaAgenda(err)) throw err;
      logger.info(`[O.S. ${os.id} agenda] compromisso ${decisao.eventoId} sumiu da agenda; criando outro`);
    }
  }

  const criado = await criarEvento(accessToken, calendarId, evento);
  await gravarEventoId(os, companyId, criado.id);
  logger.info(`[O.S. ${os.id} agenda] compromisso ${criado.id} criado para ${decisao.dia}`);
};

/**
 * Põe a sincronização na fila da O.S. e devolve na hora. NUNCA lança: o erro
 * vira log + Sentry. Quem salva a O.S. não espera (não use `await` no
 * caminho da resposta); a promessa devolvida é para teste.
 */
export const agendarAgendaDaPrevisao = (params: SincronizarAgenda): Promise<void> => {
  const id = params.serviceOrderId;
  const anterior = fila.get(id) || Promise.resolve();

  const proxima = anterior
    .then(() => SincronizarAgendaDaPrevisaoService(params))
    .catch(err => {
      Sentry.captureException(err);
      logger.error(
        `[O.S. ${id} agenda] falha ao levar a previsão de entrega para a agenda Google: ${err}`
      );
    })
    .finally(() => {
      if (fila.get(id) === proxima) fila.delete(id);
    });

  fila.set(id, proxima);
  return proxima;
};

export default agendarAgendaDaPrevisao;
