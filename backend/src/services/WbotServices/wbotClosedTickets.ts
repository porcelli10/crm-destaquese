import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { Op } from "sequelize";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import formatBody from "../../helpers/Mustache";
import SendWhatsAppMessage from "./SendWhatsAppMessage";
import UpdateTicketService from "../TicketServices/UpdateTicketService";
import { logger } from "../../utils/logger";

/**
 * Encerra sozinho o atendimento que ficou parado.
 *
 * O prazo é por CONEXÃO, em `Whatsapps.expiresTicket`, e vem em **minutos** —
 * é o que a tela promete ("Encerrar chats abertos após x minutos"). O comentário
 * antigo aqui dizia "tempo em horas" enquanto o código fazia `setMinutes`; quem
 * fosse configurar pela doc erraria por 60x. Zero (o padrão) mantém desligado.
 *
 * ## Varre `pending` também (2026-08-19)
 *
 * Antes olhava só `open`, e por isso a aba **FixIA** nunca se limpava: o que
 * caía nela ficava para sempre, até alguém fechar à mão. Medido na IBTECH,
 * 211 pendentes, 121 sem movimento havia mais de dois dias — e a equipe teve
 * de encerrar 109 na unha num dia só.
 *
 * ## A régua é INATIVIDADE, não quem falou por último
 *
 * A versão anterior exigia `ticket.fromMe` — só fechava conversa em que NÓS
 * tínhamos falado por último. Parece prudente e, em `pending`, não fecharia
 * quase nada: o que entope a fila são despedidas do cliente ("Ok, obrigado",
 * "Deus abençoe") que ninguém encerrou, e nelas quem falou por último foi ele.
 *
 * Fechar mesmo assim é honesto porque, passadas 24h da última mensagem do
 * cliente, **a janela da Meta fecha e ninguém consegue mais responder** — nem
 * a IA nem o atendente. E não se perde nada: cliente que volta a escrever
 * reabre o atendimento em `pending` com a conversa inteira
 * (`FindOrCreateTicketService`). Encerrar aqui tira da fila, não do histórico.
 *
 * ## Passa pelo `UpdateTicketService`
 *
 * Antes era um `ticket.update({status: "closed"})` cru, e isso tinha um efeito
 * silencioso: **o evento `ticket.closed` nunca saía**, então o agente de IA
 * ficava pausado para sempre nos atendimentos que o job encerrava — o cliente
 * voltava a escrever e não recebia resposta de ninguém. O serviço também emite
 * o socket na sala certa; o código antigo usava `io.to("open")`, que não é sala
 * de ninguém (o padrão é `company-<id>-<status>`), e por isso o card só sumia
 * da tela no F5.
 */
export const ClosedAllOpenTickets = async (companyId: number): Promise<void> => {
  try {
    /*
     * As conexões com prazo configurado vêm primeiro: sem nenhuma, o job sai
     * antes de tocar em `Tickets`. Hoje é o caso de todas as empresas, e este
     * atalho é o que o mantém barato rodando de minuto em minuto.
     */
    const conexoes = await Whatsapp.findAll({
      where: { companyId },
      attributes: ["id", "expiresTicket", "expiresInactiveMessage"]
    });

    const comPrazo = conexoes.filter(w => Number(w.expiresTicket || 0) > 0);
    if (!comPrazo.length) return;

    const prazoPorConexao = new Map<number, number>();
    const avisoPorConexao = new Map<number, string>();
    comPrazo.forEach(w => {
      prazoPorConexao.set(w.id, Number(w.expiresTicket));
      avisoPorConexao.set(w.id, (w.expiresInactiveMessage || "").trim());
    });

    const tickets = await Ticket.findAll({
      where: {
        companyId,
        status: { [Op.in]: ["open", "pending"] },
        isGroup: false,
        whatsappId: { [Op.in]: [...prazoPorConexao.keys()] }
      },
      order: [["updatedAt", "ASC"]]
    });

    const agora = Date.now();

    /*
     * Laço sequencial, não `forEach(async …)`: aquele não espera nada e
     * disparava todos os fechamentos de uma vez — cada um com consulta, envio
     * e webhook. Com centenas de atendimentos vencidos vira uma rajada contra
     * o banco e contra o agente de IA.
     */
    for (const ticket of tickets) {
      const minutos = prazoPorConexao.get(ticket.whatsappId);
      if (!minutos) continue;

      const paradoDesde = new Date(ticket.updatedAt).getTime();
      if (agora - paradoDesde < minutos * 60 * 1000) continue;

      try {
        const aviso = avisoPorConexao.get(ticket.whatsappId);
        if (aviso) {
          /*
           * Best-effort: com a janela de 24h fechada o envio é recusado, e
           * deixar isso subir impediria o encerramento — o atendimento
           * continuaria na fila justamente por não ter dado para avisar.
           */
          try {
            const comContato = await ticket.$get("contact");
            await SendWhatsAppMessage({
              body: formatBody(`‎ ${aviso}`, comContato),
              ticket,
              autor: AUTOR_SISTEMA
            });
          } catch (erroDoAviso: any) {
            logger.warn(
              `[fechamento automático] não avisou o ticket ${ticket.id}: ${erroDoAviso?.message}`
            );
          }
        }

        await UpdateTicketService({
          ticketData: { status: "closed" },
          ticketId: ticket.id,
          companyId
        });

        logger.info(
          `[fechamento automático] ticket ${ticket.id} (${ticket.status}) encerrado por ${minutos} min de inatividade`
        );
      } catch (erro: any) {
        logger.error(
          `[fechamento automático] falhou no ticket ${ticket.id}: ${erro?.message}`
        );
      }
    }
  } catch (erro: any) {
    logger.error(`[fechamento automático] empresa ${companyId}: ${erro?.message}`);
  }
};
