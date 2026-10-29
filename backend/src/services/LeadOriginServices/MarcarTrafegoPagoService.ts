import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import TicketOrigin from "../../models/TicketOrigin";
import { escolherEtiquetaDeOrigem } from "../../helpers/etiquetaDeOrigem";
import { logger } from "../../utils/logger";

/**
 * Marca com a etiqueta **Tráfego Pago** o atendimento que veio de anúncio — a
 * irmã do `MarcarLeadOrganicoService` (pedido do RC Tech, 29/10/2026: as duas
 * etiquetas de ORIGEM no card, para o painel e os relatórios de tráfego).
 *
 * A decisão é do CRM, que SABE a origem — não do agente de IA, que só vê a
 * conversa e não enxerga o código do clique nem o referral da Meta.
 *
 * ## Pago é anúncio, e só anúncio
 *
 * - `TicketReferral` (Click-to-WhatsApp da Meta): sempre pago;
 * - `TicketOrigin` com plataforma `google`, `meta` ou `tiktok`.
 *
 * `instagram`, `site` e `outro` NÃO contam: o `utm_source=instagram` é o link
 * da bio tanto quanto o anúncio, "site" é o próprio site, e "outro" é o código
 * que chegou sem o registro do clique. Na dúvida não se afirma — a mesma régua
 * do "Orgânico", que não etiqueta o que não conseguiu conferir.
 *
 * ## Liga criando a etiqueta, e nunca lança
 *
 * Sem etiqueta "Tráfego Pago" (ou "<grupo> | Tráfego Pago") na empresa, não faz
 * nada e não cria nada. Roda depois de a origem já estar gravada: uma falha
 * aqui não pode derrubar a mensagem nem a origem.
 */
export const PLATAFORMAS_PAGAS = new Set(["google", "meta", "tiktok"]);

export const NOME_DA_ETIQUETA_TRAFEGO_PAGO = "tráfego pago";

export const acharEtiquetaTrafegoPago = async (companyId: number): Promise<Tag | null> => {
  const tags = await Tag.findAll({ where: { companyId }, attributes: ["id", "name"] });
  return escolherEtiquetaDeOrigem(tags, NOME_DA_ETIQUETA_TRAFEGO_PAGO);
};

/**
 * Põe a etiqueta nos atendimentos que ainda não a têm. `TicketTags` não tem
 * índice único (ver `MarcarLeadOrganicoService`), então confere antes.
 */
const etiquetar = async (ticketIds: number[], etiqueta: Tag): Promise<number> => {
  const ids = Array.from(new Set(ticketIds.map(Number).filter(n => Number.isInteger(n) && n > 0)));
  if (!ids.length) return 0;
  const ja = await TicketTag.findAll({
    where: { ticketId: { [Op.in]: ids }, tagId: etiqueta.id },
    attributes: ["ticketId"],
    raw: true
  });
  const tem = new Set(ja.map(t => Number(t.ticketId)));
  const faltam = ids.filter(id => !tem.has(id));
  if (!faltam.length) return 0;
  await TicketTag.bulkCreate(faltam.map(ticketId => ({ ticketId, tagId: etiqueta.id })) as any);
  return faltam.length;
};

/** O atendimento veio de anúncio da Meta (referral): etiqueta direto. */
export const MarcarTrafegoPago = async (ticketIds: number[], companyId: number): Promise<number> => {
  try {
    if (!ticketIds?.length || !companyId) return 0;
    const etiqueta = await acharEtiquetaTrafegoPago(companyId);
    if (!etiqueta) return 0;
    const n = await etiquetar(ticketIds, etiqueta);
    if (n) logger.info(`Tráfego pago: ${n} atendimento(s) etiquetado(s) (empresa ${companyId})`);
    return n;
  } catch (err) {
    logger.error(`Falha ao marcar tráfego pago (empresa ${companyId}): ${err}`);
    return 0;
  }
};

/**
 * Depois de gravar `TicketOrigins`: etiqueta só os atendimentos cuja origem
 * GRAVADA é paga. Lê a origem de volta em vez de confiar na que chegou, porque
 * o `ignoreDuplicates` do `AplicarOrigemAoTicketService` mantém a primeira — o
 * atendimento que já era "site" não vira pago só porque uma frase de anúncio
 * passou por ele depois.
 */
export const MarcarTrafegoPagoPelaOrigem = async (ticketIds: number[], companyId: number): Promise<number> => {
  try {
    if (!ticketIds?.length || !companyId) return 0;
    const etiqueta = await acharEtiquetaTrafegoPago(companyId);
    if (!etiqueta) return 0;
    const origens = await TicketOrigin.findAll({
      where: { ticketId: { [Op.in]: ticketIds }, companyId },
      attributes: ["ticketId", "plataforma"],
      raw: true
    });
    const pagos = origens
      .filter(o => PLATAFORMAS_PAGAS.has(String(o.plataforma || "").toLowerCase()))
      .map(o => Number(o.ticketId));
    const n = await etiquetar(pagos, etiqueta);
    if (n) logger.info(`Tráfego pago: ${n} atendimento(s) etiquetado(s) pela origem (empresa ${companyId})`);
    return n;
  } catch (err) {
    logger.error(`Falha ao marcar tráfego pago pela origem (empresa ${companyId}): ${err}`);
    return 0;
  }
};
