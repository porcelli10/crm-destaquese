import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { Op } from "sequelize";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import TicketTag from "../../models/TicketTag";
import Tag from "../../models/Tag";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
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
 * ## Varre `pending` (2026-08-19) — e, desde 2026-11-30, SÓ `pending` (ver o `where`)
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
        /*
         * ## Só a aba FixIA (`pending`) — Equipe (`open`) não fecha (2026-11-30)
         *
         * Atendimento em Equipe tem DONO: a loja assumiu e às vezes deixa
         * aberto de propósito para acompanhar (aguardando pagamento, peça,
         * retorno do cliente). Na RC Tech o job fechava essas conversas no fim
         * de semana e a aba Equipe amanhecia zerada na segunda — a equipe
         * perdia a marcação do que precisava de retorno (Gabriel, 30/11). O job
         * existe para limpar a fila da IA; o que a equipe pegou, ela finaliza.
         */
        status: "pending",
        isGroup: false,
        whatsappId: { [Op.in]: [...prazoPorConexao.keys()] }
      },
      order: [["updatedAt", "ASC"]]
    });

    const agora = Date.now();

    const vencidos = tickets.filter(ticket => {
      const minutos = prazoPorConexao.get(ticket.whatsappId);
      return !!minutos && agora - new Date(ticket.updatedAt).getTime() >= minutos * 60 * 1000;
    });
    if (!vencidos.length) return;

    /*
     * ## Quem está no Suporte não fecha (2026-11-09)
     *
     * Etiqueta Suporte = o cliente está esperando a EQUIPE, não o contrário.
     * Na RC Tech (1ª empresa com prazo ligado, 24h) a IA transferia no sábado
     * fora do expediente, ninguém respondia até domingo e o job fechava: o
     * chamado sumia da aba Suporte e a equipe o achava em "Resolvidos" na
     * segunda. Quem tira a etiqueta (atendente, Retornar) devolve o chamado à
     * régua normal.
     */
    const noSuporte = new Set(
      (
        await TicketTag.findAll({
          where: { ticketId: { [Op.in]: vencidos.map(t => t.id) } },
          include: [{ model: Tag, attributes: ["name"] }]
        })
      )
        .filter(v => ehEtiquetaDeSuporte((v as any).tag?.name))
        .map(v => v.ticketId)
    );

    /*
     * Laço sequencial, não `forEach(async …)`: aquele não espera nada e
     * disparava todos os fechamentos de uma vez — cada um com consulta, envio
     * e webhook. Com centenas de atendimentos vencidos vira uma rajada contra
     * o banco e contra o agente de IA.
     */
    for (const ticket of vencidos) {
      const minutos = prazoPorConexao.get(ticket.whatsappId);
      if (noSuporte.has(ticket.id)) continue;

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
