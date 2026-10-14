import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import TicketReferral from "../../models/TicketReferral";
import TicketOrigin from "../../models/TicketOrigin";
import TicketTag from "../../models/TicketTag";
import Tag from "../../models/Tag";
import ContactAgentField from "../../models/ContactAgentField";

interface Request {
  /** Vem do `tokenAuth`: a conexão cujo token autenticou a chamada. */
  whatsappId: number | string;
  /** janela em horas, contada para trás a partir de agora (padrão 24, teto 24×31) */
  horas?: number;
  /** início explícito (ISO) — vence `horas` */
  desde?: string;
}

export type PlataformaPaga = "google" | "meta";

export interface LeadDeTrafego {
  ticketId: number;
  contactId: number;
  number: string;
  /** o nome que o CRM tem — pode ser o pushname ou o próprio número; quem lê decide se vale */
  name: string | null;
  platform: PlataformaPaga;
  /** campanha/anúncio, quando a prova trouxe */
  campaign: string | null;
  createdAt: Date;
  status: string;
  closeReason: string | null;
  lastMessageFromMe: boolean | null;
  /** coluna do Kanban (etiqueta kanban=1) em que o card está agora */
  column: { id: number; name: string; papel: string | null } | null;
  /** a ficha do contato, só os campos preenchidos (nome → valor) */
  ficha: Record<string, string>;
}

export interface LeadsDeTrafegoDaApi {
  periodo: { de: string; ate: string };
  total: number;
  porPlataforma: { google: number; meta: number };
  leads: LeadDeTrafego[];
}

const HORAS_PADRAO = 24;
const HORAS_MAX = 24 * 31;

/**
 * Os leads de TRÁFEGO PAGO (Google ou Meta) que chegaram na janela, um por
 * atendimento, com o que a loja precisa para o relatório diário: quem é, de
 * onde veio, o que a ficha já diz (aparelho/serviço) e em que pé está (coluna,
 * finalização, de quem foi a última mensagem). Pedido do Fábio em 14/10/2026
 * para o Rafael mandar no grupo do cliente todo dia.
 *
 * "Pago" aqui é PROVA, não palpite: referral da Meta (clique em anúncio,
 * `TicketReferrals`), marcador/clique do Google ou da Meta (`TicketOrigins`,
 * plataforma google/meta) ou a origem dita à mão no card como google/meta. A
 * origem manual "instagram"/"facebook" sem referral é orgânica e fica de fora.
 * Precedência igual ao relatório (`PLATAFORMA_SQL`): manual vence, depois
 * referral (meta), depois o marcador.
 */
const LeadsDeTrafegoViaApiService = async ({ whatsappId, horas, desde }: Request): Promise<LeadsDeTrafegoDaApi> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) throw new AppError("Não foi possível realizar a operação", 404);
  const { companyId } = whatsapp;

  const ate = new Date();
  let de: Date;
  if (desde && !Number.isNaN(Date.parse(desde))) de = new Date(desde);
  else de = new Date(ate.getTime() - Math.min(Math.max(Number(horas) || HORAS_PADRAO, 1), HORAS_MAX) * 3600e3);
  if (de.getTime() < ate.getTime() - HORAS_MAX * 3600e3) de = new Date(ate.getTime() - HORAS_MAX * 3600e3);

  const tickets = await Ticket.findAll({
    where: { companyId, isGroup: false, createdAt: { [Op.gte]: de, [Op.lte]: ate } },
    attributes: ["id", "contactId", "status", "closeReason", "lastMessageFromMe", "leadSource", "createdAt"],
    include: [{ model: Contact, as: "contact", attributes: ["id", "name", "number"], required: true }],
    order: [["createdAt", "ASC"]]
  });
  if (!tickets.length) return { periodo: { de: de.toISOString(), ate: ate.toISOString() }, total: 0, porPlataforma: { google: 0, meta: 0 }, leads: [] };

  const ids = tickets.map(t => t.id);
  const [referrals, origins, vinculos] = await Promise.all([
    TicketReferral.findAll({ where: { ticketId: { [Op.in]: ids } }, attributes: ["ticketId", "headline", "sourceType"], raw: true }),
    TicketOrigin.findAll({ where: { ticketId: { [Op.in]: ids } }, attributes: ["ticketId", "plataforma", "campanha"], raw: true }),
    TicketTag.findAll({
      where: { ticketId: { [Op.in]: ids } },
      attributes: ["ticketId", "tagId"],
      include: [{ model: Tag, attributes: ["id", "name", "kanban", "papel"], required: true, where: { kanban: 1 } }]
    })
  ]);
  const referralDe = new Map<number, any>(referrals.map((r: any) => [r.ticketId, r]));
  const origemDe = new Map<number, any>(origins.map((o: any) => [o.ticketId, o]));
  const colunaDe = new Map<number, { id: number; name: string; papel: string | null }>();
  for (const v of vinculos as any[]) {
    const tg = v.tag || v.Tag;
    if (tg) colunaDe.set(v.ticketId, { id: tg.id, name: tg.name, papel: tg.papel ?? null });
  }

  const plataforma = (t: Ticket): PlataformaPaga | null => {
    const manual = String(t.leadSource || "").toLowerCase();
    const ref = referralDe.get(t.id);
    const org = origemDe.get(t.id);
    const org_p = String(org?.plataforma || "").toLowerCase();
    // manual vence — exceto quando só confirma a prova (aí fica a prova, com o detalhe dela)
    if (manual && !((manual === "instagram" || manual === "facebook") && ref) && manual !== org_p) {
      return manual === "google" || manual === "meta" ? manual : null;
    }
    if (ref) return "meta";
    if (org_p === "google" || org_p === "meta") return org_p;
    return null;
  };

  const pagos = tickets.map(t => ({ t, platform: plataforma(t) })).filter(x => x.platform) as { t: Ticket; platform: PlataformaPaga }[];
  const contatos = Array.from(new Set(pagos.map(x => x.t.contactId)));
  const campos = contatos.length
    ? await ContactAgentField.findAll({ where: { companyId, contactId: { [Op.in]: contatos } }, attributes: ["contactId", "name", "value"], raw: true })
    : [];
  const fichaDe = new Map<number, Record<string, string>>();
  for (const c of campos as any[]) {
    const v = String(c.value ?? "").trim();
    if (!v) continue;
    const f = fichaDe.get(c.contactId) || {};
    f[String(c.name)] = v;
    fichaDe.set(c.contactId, f);
  }

  const leads: LeadDeTrafego[] = pagos.map(({ t, platform }) => {
    const ref = referralDe.get(t.id);
    const org = origemDe.get(t.id);
    const contact: any = (t as any).contact || {};
    return {
      ticketId: t.id,
      contactId: t.contactId,
      number: String(contact.number || ""),
      name: contact.name && String(contact.name).trim() !== String(contact.number || "").trim() ? String(contact.name).trim() : null,
      platform,
      campaign: (platform === "meta" && ref?.headline) || org?.campanha || null,
      createdAt: t.createdAt,
      status: t.status,
      closeReason: t.closeReason || null,
      lastMessageFromMe: typeof t.lastMessageFromMe === "boolean" ? t.lastMessageFromMe : null,
      column: colunaDe.get(t.id) || null,
      ficha: fichaDe.get(t.contactId) || {}
    };
  });

  return {
    periodo: { de: de.toISOString(), ate: ate.toISOString() },
    total: leads.length,
    porPlataforma: { google: leads.filter(l => l.platform === "google").length, meta: leads.filter(l => l.platform === "meta").length },
    leads
  };
};

export default LeadsDeTrafegoViaApiService;
