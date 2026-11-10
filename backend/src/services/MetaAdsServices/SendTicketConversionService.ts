import RegistrarConversaoMetaService from "./RegistrarConversaoMetaService";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import TicketReferral from "../../models/TicketReferral";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import MetaCredential from "../../models/MetaCredential";
import MetaAdAccount from "../../models/MetaAdAccount";
import MetaConversionConfig from "../../models/MetaConversionConfig";
import { pixelDaConexao } from "./pixelDaConexao";
import { getClosedTagId } from "../../helpers/KanbanClosedColumn";
import { cardNaColunaDeFechamento } from "../../helpers/colunaDoCard";
import {
  obterOuCriarDataset,
  enviarEvento,
  explicarErro,
  modoDeEnvio
} from "./metaConversionsApi";

/** Evento enviado ao fechar o negócio. */
const EVENT_NAME = "Purchase";

interface Request {
  ticketId: number;
  companyId: number;
}

type Resultado =
  | { enviado: true; valor: number }
  | { enviado: false; motivo: string };

/**
 * Devolve a venda à Meta quando o card está na coluna de fechamento COM valor.
 *
 * Fecha o ciclo do anúncio Click-to-WhatsApp: a Meta sabe quanto gastou para
 * gerar a conversa, mas só sabe que ela virou venda se contarmos. Com o evento,
 * a campanha passa a mirar quem compra em vez de quem só puxa conversa.
 *
 * Pode ser chamado de qualquer caminho que mexa na coluna ou no valor: ele
 * revalida TODAS as condições no banco, e por isso é idempotente. Nunca lança —
 * falar com a Meta não pode derrubar a operação do CRM.
 *
 * Só envia quando há valor: um Purchase de R$ 0 estragaria o ROAS que a Meta
 * calcula. Card arrastado para "Fechado" sem valor fica pendente, e a conversão
 * sai sozinha assim que o valor for lançado.
 */
const SendTicketConversionService = async ({
  ticketId,
  companyId
}: Request): Promise<Resultado> => {
  try {
    const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
    if (!ticket) return { enviado: false, motivo: "ticket não encontrado" };

    // Está mesmo na coluna de fechamento? Quem chama pode ter movido para
    // outra coluna; a verdade é o banco.
    //
    // Esta é a primeira pergunta, e não o valor, porque é ela que separa o
    // silêncio do aviso: o serviço roda a CADA movimento de card, e logar
    // fora da coluna de fechamento afogaria o log. Daqui para baixo, todo
    // não-envio é registrado — o card fechou e a venda não foi devolvida, e
    // quem configurou merece saber por quê sem abrir o banco.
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
        `[meta-capi] ticket ${ticket.id} fechou mas a conversão não saiu: ${motivo}`
      );
      return { enviado: false, motivo };
    };

    // Sem valor lançado no card, vale o VALOR MÉDIO configurado (10/10/2026):
    // quase ninguém digita o valor, e a venda ficava parada para sempre.
    const configValor = await MetaConversionConfig.findOne({
      where: { companyId, active: true }
    });
    const valor =
      Number(ticket.value) > 0
        ? Number(ticket.value)
        : Number(configValor?.defaultValue) || 0;
    if (valor <= 0) return desistir("sem valor lançado");

    // Sem o id do clique não há o que atribuir: o atendimento não veio de
    // anúncio (ou veio antes de gravarmos referral).
    const referral = await TicketReferral.findOne({
      where: { ticketId: ticket.id }
    });
    if (!referral?.ctwaClid) {
      return desistir("atendimento não veio de anúncio (sem ctwa_clid)");
    }
    // Reentrada normal (o card volta para a coluna, alguém corrige o valor):
    // não é problema, não polui o log.
    if (referral.conversionSentAt) {
      return { enviado: false, motivo: "conversão já enviada" };
    }

    const whatsapp = ticket.whatsappId
      ? await Whatsapp.findByPk(ticket.whatsappId)
      : null;
    // Modo CRM: o evento vai casado por telefone/e-mail, sem depender da WABA.
    const modo = modoDeEnvio(configValor?.sendMode);
    if (modo !== "crm" && !whatsapp?.officialWabaId) {
      return desistir("conexão sem WABA (canal não oficial)");
    }
    const contato =
      modo === "crm" && ticket.contactId ? await Contact.findByPk(ticket.contactId) : null;

    const conta = await MetaAdAccount.findOne({
      where: { companyId, active: true },
      include: [{ model: MetaCredential }],
      order: [["id", "ASC"]]
    });

    // Destino: o dataset próprio da empresa (token do Gerenciador de Eventos)
    // vem primeiro. É o caminho que não depende de App Review — quem
    // configurou já provou que o token escreve, no teste do cadastro.
    // Com mais de um pixel, o da WABA por onde o lead chegou (pixelDaConexao).
    const config = await pixelDaConexao(companyId, whatsapp);

    // Sem destino próprio, cai no caminho oficial: dataset criado na WABA,
    // assinado pelo token da integração de ANÚNCIOS. A conta de anúncios vem
    // primeiro porque a credencial pode ser de outra empresa (a Destaque-se
    // rodando anúncios para o cliente).
    const credential =
      conta?.credential ||
      (await MetaCredential.findOne({ where: { companyId } }));

    if (!config && !credential?.accessToken) {
      return desistir(
        "sem destino: configure o dataset em Anúncios (Meta) > Conversões"
      );
    }

    // Reserva ANTES de enviar: dois caminhos podem disparar ao mesmo tempo
    // (lançar o valor já move o card), e a Meta não deduplica. Quem não
    // conseguir marcar, desiste.
    const [reservados] = await TicketReferral.update(
      { conversionSentAt: new Date() } as any,
      { where: { id: referral.id, conversionSentAt: null } }
    );
    if (!reservados) {
      return { enviado: false, motivo: "conversão já enviada" };
    }

    try {
      let datasetId = config?.datasetId || whatsapp?.metaDatasetId;
      const token = config?.accessToken || credential!.accessToken;

      if (!datasetId) {
        datasetId = await obterOuCriarDataset(
          whatsapp!.officialWabaId,
          credential!.accessToken
        );
        await whatsapp!.update({ metaDatasetId: datasetId });
      }

      const eventId = `crm-ticket-${ticket.id}`;

      await enviarEvento(datasetId, token, {
        eventName: EVENT_NAME,
        ctwaClid: referral.ctwaClid,
        wabaId: whatsapp?.officialWabaId,
        value: valor,
        currency: conta?.currency || "BRL",
        eventId,
        modo,
        contato: contato
        ? { phone: contato.number, email: contato.email, name: contato.name }
        : null
      });

      await referral.update({
        conversionValue: valor,
        conversionEventId: eventId
      } as any);

      // Sinal de vida na tela, para não precisar de log de container.
      if (config) {
        await config.update({ lastEventAt: new Date(), lastError: null });
      }

      await RegistrarConversaoMetaService({
        companyId,
        ticketId: ticket.id,
        config,
        datasetId,
        eventName: EVENT_NAME,
        eventId,
        value: valor,
        origin: "venda"
      });

      logger.info(
        `[meta-capi] ${EVENT_NAME} de ${valor} enviado ao dataset ${datasetId} (ticket ${ticket.id}, anúncio ${referral.sourceId})`
      );

      return { enviado: true, valor };
    } catch (err) {
      // Libera a trava: o erro pode ser temporário (rede, token a renovar) e a
      // próxima mudança de status deve poder tentar de novo.
      await TicketReferral.update(
        { conversionSentAt: null } as any,
        { where: { id: referral.id } }
      );

      const motivo = explicarErro(err);
      if (config) {
        await config.update({ lastError: motivo });
      }

      await RegistrarConversaoMetaService({
        companyId,
        ticketId: ticket.id,
        config,
        datasetId: config?.datasetId || whatsapp?.metaDatasetId,
        eventName: EVENT_NAME,
        eventId: `crm-ticket-${ticket.id}`,
        value: valor,
        origin: "venda",
        erro: motivo
      });

      logger.error(
        `[meta-capi] falha ao enviar a conversão do ticket ${ticket.id}: ${motivo}`
      );
      return { enviado: false, motivo: "falha ao falar com a Meta" };
    }
  } catch (err) {
    logger.error(
      `[meta-capi] erro inesperado ao processar a conversão do ticket ${ticketId}: ${err}`
    );
    return { enviado: false, motivo: "erro inesperado" };
  }
};

export default SendTicketConversionService;
