import { Op } from "sequelize";
import { logger } from "../../utils/logger";
import Ticket from "../../models/Ticket";
import TicketReferral from "../../models/TicketReferral";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import MetaConversionConfig from "../../models/MetaConversionConfig";
import MetaConversionLog from "../../models/MetaConversionLog";
import { enviarEvento, explicarErro, modoDeEnvio } from "./metaConversionsApi";
import RegistrarConversaoMetaService from "./RegistrarConversaoMetaService";
import { datasetDaConexao, filtrarPixelsDaConexao } from "./pixelDaConexao";

/** A Meta só atribui eventos até 7 dias depois do clique no anúncio. */
const JANELA_DE_ATRIBUICAO_MS = 7 * 24 * 3600 * 1000;

/**
 * Nomes que a Conversions API for Business Messaging documenta. O "Lead" do
 * pixel de site é recusado aqui — o equivalente é `LeadSubmitted`. Outros
 * nomes são aceitos digitados (a Meta decide), mas vão pelo mesmo formato.
 */
export const EVENTOS_DE_MENSAGEM = ["Purchase", "LeadSubmitted"];

const NOME_VALIDO = /^[A-Za-z][A-Za-z0-9_]{1,63}$/;

interface Request {
  ticketId: number;
  companyId: number;
  eventName: string;
  /** Destinos escolhidos na ação. Vazio = o primeiro destino ativo. */
  configIds?: number[];
  /** Vazio/0 = usa o valor do card, se houver. */
  value?: number | string | null;
  currency?: string;
  automationId?: number | null;
}

interface Detalhe {
  destino: string;
  ok: boolean;
  motivo?: string;
}

type Resultado = { enviado: boolean; motivo?: string; detalhes: Detalhe[] };

const paraNumero = (v: unknown): number => {
  const n = Number(String(v ?? "").replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/**
 * A ação "Disparar conversão" das automações: o card entrou na coluna, e o
 * evento escolhido vai à Meta para os pixels escolhidos.
 *
 * Só funciona para lead que veio de anúncio de WhatsApp (precisa do `ctwa_clid`
 * do clique): sem ele a Meta não tem como atribuir o evento a campanha
 * nenhuma, e mandar assim só sujaria o dataset. Nesse caso a ação diz por quê
 * — na gaveta de execuções aparece como falha, nunca como "rodou".
 *
 * A Meta não deduplica Business Messaging, então a trava é nossa: o log guarda
 * o que já saiu por (atendimento, evento, automação, destino), e o card que
 * sai e volta à coluna não manda o mesmo evento duas vezes. Nunca lança.
 */
const DispararEventoMetaService = async ({
  ticketId,
  companyId,
  eventName,
  configIds = [],
  value,
  currency,
  automationId = null
}: Request): Promise<Resultado> => {
  const falhou = (motivo: string): Resultado => ({ enviado: false, motivo, detalhes: [] });

  try {
    const nome = String(eventName || "").trim();
    if (!NOME_VALIDO.test(nome)) {
      return falhou("evento inválido: use só letras, números e _ (ex.: Purchase)");
    }

    const ticket = await Ticket.findOne({ where: { id: ticketId, companyId } });
    if (!ticket) return falhou("atendimento não encontrado");

    const referral = await TicketReferral.findOne({ where: { ticketId: ticket.id } });
    if (!referral?.ctwaClid) {
      return falhou("o atendimento não veio de anúncio (sem ctwa_clid) — a Meta não teria como atribuir");
    }

    const clique = referral.createdAt ? new Date(referral.createdAt).getTime() : 0;
    if (clique && Date.now() - clique > JANELA_DE_ATRIBUICAO_MS) {
      return falhou("o clique no anúncio tem mais de 7 dias (fora da janela da Meta)");
    }

    const whatsapp = ticket.whatsappId ? await Whatsapp.findByPk(ticket.whatsappId) : null;

    const ids = (configIds || []).map(Number).filter(n => Number.isInteger(n) && n > 0);
    // O companyId vai na BUSCA: um id solto não pode usar o pixel de outra empresa.
    const configs = await MetaConversionConfig.findAll({
      where: { companyId, active: true, ...(ids.length ? { id: { [Op.in]: ids } } : {}) },
      order: [["id", "ASC"]]
    });
    // Pixel de outro número seria recusado pela Meta: ficam os da WABA por
    // onde o lead chegou (e os de modo CRM). Sem escolha na ação, o primeiro
    // deles; sem saber a WABA, a lista como veio.
    const daConexao =
      configs.length > 1
        ? filtrarPixelsDaConexao(configs, await datasetDaConexao(whatsapp))
        : configs;
    const alvos = ids.length ? daConexao : daConexao.slice(0, 1);
    if (!alvos.length) {
      return falhou(
        ids.length
          ? "os destinos escolhidos não existem ou estão desligados"
          : "sem destino: cadastre um pixel em Anúncios (Meta) > Conversões"
      );
    }

    const valor = paraNumero(value) || paraNumero(ticket.value);
    if (nome === "Purchase" && !valor) {
      return falhou("Purchase precisa de valor: informe na ação ou lance o valor no card");
    }

    const detalhes: Detalhe[] = [];
    // Só o destino em modo CRM usa o contato (telefone/e-mail em hash).
    const contato =
      alvos.some(c => modoDeEnvio(c.sendMode) === "crm") && ticket.contactId
        ? await Contact.findByPk(ticket.contactId)
        : null;

    for (const config of alvos) {
      const destino = config.name || config.datasetId;
      const eventId = `crm-auto-${automationId || 0}-${ticket.id}-${nome}`;

      const jaSaiu = await MetaConversionLog.count({
        where: {
          companyId,
          ticketId: ticket.id,
          configId: config.id,
          eventName: nome,
          automationId: automationId ?? null,
          status: "enviado",
          origin: "automacao"
        }
      });
      if (jaSaiu) {
        detalhes.push({ destino, ok: true, motivo: "já enviado antes" });
        continue;
      }

      const modo = modoDeEnvio(config.sendMode);
      // O destino de conversa precisa da WABA; o de CRM não.
      if (modo !== "crm" && !whatsapp?.officialWabaId) {
        detalhes.push({ destino, ok: false, motivo: "conexão sem WABA (canal não oficial)" });
        continue;
      }

      try {
        await enviarEvento(config.datasetId, config.accessToken, {
          eventName: nome,
          ctwaClid: referral.ctwaClid,
          wabaId: whatsapp?.officialWabaId,
          value: valor || undefined,
          currency: currency || "BRL",
          eventId,
          modo,
          contato: contato
          ? { phone: contato.number, email: contato.email, name: contato.name }
          : null
        });
        await config.update({ lastEventAt: new Date(), lastError: null });
        await RegistrarConversaoMetaService({
          companyId,
          ticketId: ticket.id,
          config,
          eventName: nome,
          eventId,
          value: valor,
          origin: "automacao",
          automationId
        });
        logger.info(
          `[meta-capi] ${nome} enviado ao destino "${destino}" (ticket ${ticket.id}, automação ${automationId})`
        );
        detalhes.push({ destino, ok: true });
      } catch (err) {
        const motivo = explicarErro(err);
        await config.update({ lastError: motivo });
        await RegistrarConversaoMetaService({
          companyId,
          ticketId: ticket.id,
          config,
          eventName: nome,
          eventId,
          value: valor,
          origin: "automacao",
          erro: motivo,
          automationId
        });
        logger.error(`[meta-capi] falha ao enviar ${nome} ao destino "${destino}": ${motivo}`);
        detalhes.push({ destino, ok: false, motivo });
      }
    }

    const erros = detalhes.filter(d => !d.ok);
    return {
      enviado: erros.length === 0,
      motivo: erros.length
        ? erros.map(e => `${e.destino}: ${e.motivo}`).join("; ")
        : undefined,
      detalhes
    };
  } catch (err) {
    logger.error(`[meta-capi] erro inesperado ao disparar ${eventName} do ticket ${ticketId}: ${err}`);
    return falhou("erro inesperado");
  }
};

export default DispararEventoMetaService;
