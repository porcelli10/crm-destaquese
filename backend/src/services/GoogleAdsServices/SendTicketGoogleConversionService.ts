import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import TicketTag from "../../models/TicketTag";
import TicketOrigin from "../../models/TicketOrigin";
import GoogleAdsCredential from "../../models/GoogleAdsCredential";
import { getClosedTagId } from "../../helpers/KanbanClosedColumn";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import {
  googleAdsConfigurado,
  obterAccessToken,
  enviarConversao,
  explicarFalhaHttp
} from "./googleAdsApi";

/**
 * Devolve a venda ao Google Ads quando o card está na coluna de fechamento
 * COM valor.
 *
 * É o gêmeo do `SendTicketConversionService` da Meta, e de propósito: as duas
 * plataformas fazem a mesma pergunta ("esta conversa virou venda?") e a
 * operação move UM card. Um serviço só, tentando falar com as duas, teria de
 * decidir o que fazer quando uma aceita e a outra recusa — e a resposta é
 * "nada", porque são registros independentes.
 *
 * Pode ser chamado de qualquer caminho que mexa na coluna ou no valor: ele
 * revalida TUDO no banco e por isso é idempotente. Nunca lança.
 *
 * ## O que NÃO foi verificado
 *
 * Este caminho nunca falou com a API real: exige developer token com acesso
 * Basic aprovado pelo Google, que não existe ainda. Sem ele, o serviço desiste
 * na primeira pergunta e diz o motivo. Quando o token existir, a primeira
 * venda fechada é o teste — e o `lastError` da credencial é onde procurar.
 */

interface Request {
  ticketId: number;
  companyId: number;
}

type Resultado =
  | { enviado: true; valor: number }
  | { enviado: false; motivo: string };

/**
 * O Google aceita conversão de clique com até 90 dias.
 *
 * Passado isso ele responde `CLICK_NOT_FOUND`, que é indistinguível de "gclid
 * inválido" — então conferimos antes, para o motivo na tela ser o verdadeiro.
 */
const JANELA_EM_DIAS = 90;

const SendTicketGoogleConversionService = async ({
  ticketId,
  companyId
}: Request): Promise<Resultado> => {
  try {
    if (!googleAdsConfigurado()) {
      return { enviado: false, motivo: "Google Ads não configurado no servidor" };
    }

    const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
    if (!ticket) return { enviado: false, motivo: "ticket não encontrado" };

    // A coluna vem primeiro, e não o valor: este serviço roda a CADA movimento
    // de card, e logar fora da coluna de fechamento afogaria o log. Daqui para
    // baixo, todo não-envio é registrado.
    // Coluna marcada no funil (caminho rápido) OU a régua do relatório: papel
    // "Fechamento" ou nome de fechamento (10/10/2026 — só 3 empresas tinham a
    // coluna marcada, e o card ia para "Fechado" sem nada sair).
    const closedTagId = await getClosedTagId(companyId, ticket);
    const naColunaMarcada = closedTagId
      ? await TicketTag.findOne({ where: { ticketId: ticket.id, tagId: closedTagId } })
      : null;
    if (!naColunaMarcada && !(await cardNaColunaDeFechamento(ticket.id, companyId))) {
      return { enviado: false, motivo: "card não está na coluna de fechamento" };
    }

    const desistir = (motivo: string): Resultado => {
      logger.info(
        `[google-ads] ticket ${ticket.id} fechou mas a conversão não saiu: ${motivo}`
      );
      return { enviado: false, motivo };
    };

    const valor = Number(ticket.value) || 0;
    // Conversão de R$ 0 estraga o ROAS que o Google calcula, exatamente como
    // na Meta. Card fechado sem valor fica pendente e a conversão sai sozinha
    // quando o valor for lançado.
    if (valor <= 0) return desistir("sem valor lançado");

    const origem = await TicketOrigin.findOne({
      where: { ticketId: ticket.id, companyId }
    });

    // Sem `gclid` não há o que atribuir. É o caso de todo lead que veio por
    // FRASE e não por código — a fatia 1 identifica a campanha, mas não o
    // clique, e o Google exige o clique.
    if (!origem?.clickId) {
      return desistir(
        "atendimento sem gclid (veio por frase, não pelo código da landing)"
      );
    }

    if (origem.conversionSentAt) {
      // Reentrada normal (o card volta para a coluna, alguém corrige o valor).
      return { enviado: false, motivo: "conversão já enviada" };
    }

    const dias =
      (Date.now() - new Date(origem.createdAt).getTime()) / 86_400_000;
    if (dias > JANELA_EM_DIAS) {
      return desistir(
        `o clique tem ${Math.floor(dias)} dias e o Google só aceita até ${JANELA_EM_DIAS}`
      );
    }

    const credencial = await GoogleAdsCredential.findOne({
      where: { companyId, active: true }
    });

    if (!credencial?.refreshToken) {
      return desistir("Google Ads não conectado nesta empresa");
    }
    if (!credencial.customerId || !credencial.conversionActionId) {
      return desistir(
        "falta escolher a conta de anúncios e a ação de conversão"
      );
    }

    // Reserva ANTES de enviar: dois caminhos podem disparar ao mesmo tempo
    // (lançar o valor já move o card), e não dá para depender do Google
    // deduplicar. Quem não conseguir marcar, desiste.
    const [reservados] = await TicketOrigin.update(
      { conversionSentAt: new Date(), conversionValue: valor } as any,
      { where: { id: origem.id, conversionSentAt: null } }
    );
    if (!reservados) {
      return { enviado: false, motivo: "conversão já enviada" };
    }

    try {
      const accessToken = await obterAccessToken(credencial.refreshToken);

      const { ok, erro } = await enviarConversao({
        accessToken,
        customerId: credencial.customerId,
        loginCustomerId: credencial.loginCustomerId,
        conversionActionId: credencial.conversionActionId,
        gclid: origem.clickId,
        valor,
        moeda: credencial.currencyCode || "BRL",
        // A data da VENDA é agora; a do clique é o `createdAt` da origem. O
        // Google recusa conversão anterior ao clique, e usar a data do clique
        // aqui contaria a venda no dia errado do relatório.
        quando: new Date(),
        orderId: `ticket-${ticket.id}`
      });

      if (!ok) throw new Error(erro || "recusa sem motivo");

      await credencial.update({ lastEventAt: new Date(), lastError: null });

      logger.info(
        `[google-ads] conversão de ${valor} enviada (ticket ${ticket.id}, ação ${credencial.conversionActionId})`
      );

      return { enviado: true, valor };
    } catch (err: any) {
      // Devolve a reserva: sem isto, uma falha de rede queimaria a conversão
      // para sempre e a venda nunca chegaria ao Google.
      const motivo = err?.message?.startsWith("o ")
        ? err.message
        : explicarFalhaHttp(err);

      await TicketOrigin.update(
        { conversionSentAt: null, conversionError: motivo } as any,
        { where: { id: origem.id } }
      );
      await credencial.update({ lastError: motivo });

      logger.error(
        `[google-ads] falha ao enviar a conversão do ticket ${ticket.id}: ${motivo}`
      );

      return { enviado: false, motivo };
    }
  } catch (err) {
    logger.error(`[google-ads] erro inesperado no ticket ${ticketId}: ${err}`);
    return { enviado: false, motivo: "erro inesperado" };
  }
};

export default SendTicketGoogleConversionService;
