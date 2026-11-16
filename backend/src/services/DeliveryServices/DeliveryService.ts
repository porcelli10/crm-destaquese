import crypto from "crypto";
import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import Courier from "../../models/Courier";
import Delivery from "../../models/Delivery";
import CourierPosition from "../../models/CourierPosition";
import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import Message from "../../models/Message";
import ServiceOrder from "../../models/ServiceOrder";
import Company from "../../models/Company";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { extrairCoordenadas } from "../../helpers/localizacaoParaEnvio";
import { nomeDaLojaParaAssinatura } from "../ServiceOrderServices/GenerateServiceOrderPdfService";
import {
  SEM_SINAL_MS,
  STATUS_ATIVOS,
  STATUS_FINAIS,
  TIPOS,
  distanciaMetros,
  mensagemChegando,
  mensagemConcluida,
  mensagemDeSaida,
  numeroDaEntrega
} from "../../helpers/entregaMotoboy";
import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";

/*
 * Entrega e busca com motoboy, acompanhada ao vivo.
 *
 * O motoboy usa o app Traccar Client (gratuito, Android e iPhone), que manda a
 * posição em segundo plano para `/public/rastreio`. O CRM só GRAVA posição
 * enquanto ele tem entrega em andamento; o cliente vê o mapa pelo link
 * `/entrega/<token>`, que para de mostrar a posição quando a entrega termina.
 */

const texto = (v: any): string | null => {
  const t = String(v ?? "").trim();
  return t || null;
};

const token128 = () => crypto.randomBytes(16).toString("hex");

export const linkDaEntrega = (publicToken: string): string | null =>
  process.env.FRONTEND_URL
    ? `${process.env.FRONTEND_URL.replace(/\/+$/, "")}/entrega/${publicToken}`
    : null;

export const avisarTela = (companyId: number, id: number) => {
  try {
    getIO()
      .to(`company-${companyId}-mainchannel`)
      .emit(`company-${companyId}-delivery`, { action: "update", id });
  } catch (err) {
    // sem socket (script/teste)
  }
};

// ---------- Motoboys ----------

export const serializarMotoboy = (c: Courier, admin: boolean) => ({
  id: c.id,
  name: c.name,
  phone: c.phone,
  active: c.active,
  lastLat: c.lastLat,
  lastLng: c.lastLng,
  lastAt: c.lastAt,
  lastSeenAt: c.lastSeenAt,
  lastBattery: c.lastBattery,
  lastSpeed: c.lastSpeed,
  semSinal: !c.lastAt || Date.now() - new Date(c.lastAt).getTime() > SEM_SINAL_MS,
  ...(admin ? { trackerToken: c.trackerToken } : {})
});

export const listarMotoboys = async (companyId: number, admin: boolean) => {
  const lista = await Courier.findAll({ where: { companyId }, order: [["name", "ASC"]] });
  return lista.map(c => serializarMotoboy(c, admin));
};

export const salvarMotoboy = async (
  companyId: number,
  dados: Record<string, any>,
  id?: number | string
) => {
  const name = texto(dados.name);
  if (!name) throw new AppError("Informe o nome do motoboy.");

  if (id) {
    const c = await Courier.findOne({ where: { id, companyId } });
    if (!c) throw new AppError("Motoboy não encontrado.", 404);
    await c.update({
      name,
      phone: texto(dados.phone),
      ...(dados.active !== undefined ? { active: Boolean(dados.active) } : {})
    });
    return c;
  }

  return Courier.create({
    companyId,
    name,
    phone: texto(dados.phone),
    active: true,
    trackerToken: token128()
  } as any);
};

/** Novo identificador: o anterior para de valer na hora (celular perdido). */
export const trocarTokenDoMotoboy = async (companyId: number, id: number | string) => {
  const c = await Courier.findOne({ where: { id, companyId } });
  if (!c) throw new AppError("Motoboy não encontrado.", 404);
  await c.update({ trackerToken: token128() });
  return c;
};

// ---------- Entregas ----------

const INCLUDES = [
  { model: Courier, as: "courier" },
  { model: Contact, as: "contact", attributes: ["id", "name", "number"] },
  { model: ServiceOrder, as: "serviceOrder", attributes: ["id", "number"] }
];

export const carregarEntrega = async (id: number | string, companyId: number) => {
  const e = await Delivery.findOne({ where: { id, companyId }, include: INCLUDES as any });
  if (!e) throw new AppError("Entrega não encontrada.", 404);
  return e;
};

export const serializarEntrega = (e: Delivery, admin: boolean) => {
  const c = e.courier;
  const temDestino = e.destLat !== null && e.destLng !== null;
  const ativa = STATUS_ATIVOS.includes(e.status);
  const distancia =
    ativa && c && c.lastLat !== null && c.lastLng !== null && temDestino
      ? distanciaMetros(c.lastLat, c.lastLng, e.destLat as number, e.destLng as number)
      : null;

  return {
    id: e.id,
    number: e.number,
    numero: numeroDaEntrega(e.number),
    kind: e.kind,
    status: e.status,
    customerName: e.customerName,
    customerPhone: e.customerPhone,
    address: e.address,
    destLat: e.destLat,
    destLng: e.destLng,
    notes: e.notes,
    ticketId: e.ticketId,
    contactId: e.contactId,
    serviceOrderId: e.serviceOrderId,
    serviceOrderNumber: e.serviceOrder ? e.serviceOrder.number : null,
    courier: c ? serializarMotoboy(c, admin) : null,
    distanciaM: distancia,
    link: linkDaEntrega(e.publicToken),
    startedAt: e.startedAt,
    arrivingAt: e.arrivingAt,
    finishedAt: e.finishedAt,
    createdAt: e.createdAt
  };
};

interface Listagem {
  companyId: number;
  admin: boolean;
  situacao?: string;
  searchParam?: string;
}

export const listarEntregas = async ({ companyId, admin, situacao, searchParam }: Listagem) => {
  const where: any = { companyId };
  if (situacao === "concluidas") {
    where.status = { [Op.in]: STATUS_FINAIS };
  } else {
    where.status = { [Op.notIn]: STATUS_FINAIS };
  }
  const busca = texto(searchParam);
  if (busca) {
    where[Op.or] = [
      { customerName: { [Op.iLike]: `%${busca}%` } },
      { address: { [Op.iLike]: `%${busca}%` } },
      { customerPhone: { [Op.like]: `%${busca.replace(/\D/g, "") || busca}%` } }
    ];
  }

  const lista = await Delivery.findAll({
    where,
    include: INCLUDES as any,
    order: situacao === "concluidas" ? [["finishedAt", "DESC"]] : [["createdAt", "ASC"]],
    limit: 200
  });
  return lista.map(e => serializarEntrega(e, admin));
};

/** Destino: link do Maps / "lat,lng" colado, ou lat+lng do clique no mapa. */
const lerDestino = (dados: Record<string, any>): { destLat: number | null; destLng: number | null } | null => {
  if (dados.destLat !== undefined || dados.destLng !== undefined) {
    const lat = Number(dados.destLat);
    const lng = Number(dados.destLng);
    if (dados.destLat === null || dados.destLat === "") return { destLat: null, destLng: null };
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
      throw new AppError("Coordenadas do destino inválidas.");
    }
    return { destLat: lat, destLng: lng };
  }
  if (dados.destino !== undefined) {
    if (!texto(dados.destino)) return { destLat: null, destLng: null };
    const c = extrairCoordenadas(dados.destino);
    if (!c) {
      throw new AppError(
        "Não entendi o destino. Cole o link do Google Maps (o da barra de endereço) ou as coordenadas, ou marque no mapa."
      );
    }
    return { destLat: c.latitude, destLng: c.longitude };
  }
  return null;
};

const motoboyDaEmpresa = async (courierId: any, companyId: number) => {
  if (courierId === null || courierId === undefined || courierId === "") return null;
  const c = await Courier.findOne({ where: { id: courierId, companyId, active: true } });
  if (!c) throw new AppError("Motoboy não encontrado ou desativado.");
  return c.id;
};

const proximoNumero = async (companyId: number) => {
  const ultimo = await Delivery.findOne({
    where: { companyId },
    order: [["number", "DESC"]],
    attributes: ["number"]
  });
  return (ultimo?.number || 0) + 1;
};

export const criarEntrega = async (companyId: number, userId: number, dados: Record<string, any>) => {
  const kind = TIPOS.includes(dados.kind) ? dados.kind : "entrega";

  let ticketId: number | null = null;
  let contactId: number | null = null;
  let customerName = texto(dados.customerName);
  let customerPhone = texto(dados.customerPhone);

  if (dados.ticketId) {
    const t = await Ticket.findOne({
      where: { id: dados.ticketId, companyId },
      include: [{ model: Contact, as: "contact", attributes: ["id", "name", "number"] }]
    });
    if (!t) throw new AppError("Atendimento não encontrado.");
    ticketId = t.id;
    contactId = t.contactId;
    customerName = customerName || t.contact?.name || null;
    customerPhone = customerPhone || t.contact?.number || null;
  } else if (dados.contactId) {
    const c = await Contact.findOne({ where: { id: dados.contactId, companyId } });
    if (!c) throw new AppError("Contato não encontrado.");
    contactId = c.id;
    customerName = customerName || c.name;
    customerPhone = customerPhone || c.number;
  }

  if (!customerName) throw new AppError("Informe o cliente.");

  let serviceOrderId: number | null = null;
  if (dados.serviceOrderId) {
    const os = await ServiceOrder.findOne({ where: { id: dados.serviceOrderId, companyId } });
    if (!os) throw new AppError("O.S. não encontrada.");
    serviceOrderId = os.id;
  }

  const destino = lerDestino(dados) || { destLat: null, destLng: null };
  const courierId = await motoboyDaEmpresa(dados.courierId, companyId);

  let entrega: Delivery | null = null;
  for (let tentativa = 0; tentativa < 3 && !entrega; tentativa += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      entrega = await Delivery.create({
        companyId,
        number: await proximoNumero(companyId),
        kind,
        status: "aguardando",
        courierId,
        ticketId,
        contactId,
        serviceOrderId,
        customerName,
        customerPhone,
        address: texto(dados.address),
        notes: texto(dados.notes),
        ...destino,
        publicToken: token128(),
        userId
      } as any);
    } catch (err: any) {
      if (err?.name !== "SequelizeUniqueConstraintError") throw err;
    }
  }
  if (!entrega) throw new AppError("Não foi possível numerar a entrega. Tente de novo.");

  return carregarEntrega(entrega.id, companyId);
};

export const atualizarEntrega = async (
  id: number | string,
  companyId: number,
  dados: Record<string, any>
) => {
  const e = await carregarEntrega(id, companyId);
  if (STATUS_FINAIS.includes(e.status)) throw new AppError("Entrega encerrada não pode ser editada.");

  const campos: Record<string, any> = {};
  ["customerName", "customerPhone", "address", "notes"].forEach(k => {
    if (dados[k] !== undefined) campos[k] = texto(dados[k]);
  });
  if (dados.kind !== undefined && TIPOS.includes(dados.kind)) campos.kind = dados.kind;
  const destino = lerDestino(dados);
  if (destino) Object.assign(campos, destino);
  if (dados.courierId !== undefined) {
    if (STATUS_ATIVOS.includes(e.status) && !dados.courierId) {
      throw new AppError("A entrega está em andamento: escolha outro motoboy em vez de tirar.");
    }
    campos.courierId = await motoboyDaEmpresa(dados.courierId, companyId);
  }

  await e.update(campos);
  return carregarEntrega(e.id, companyId);
};

// ---------- Mensagens ao cliente ----------

export interface ResultadoDoEnvio {
  enviado: boolean;
  motivo?: string;
}

const ticketDaEntrega = async (e: Delivery): Promise<Ticket | null> => {
  let id = e.ticketId;
  if (!id && e.contactId) {
    const t = await Ticket.findOne({
      where: { contactId: e.contactId, companyId: e.companyId },
      order: [["updatedAt", "DESC"]],
      attributes: ["id"]
    });
    id = t?.id || null;
  }
  if (!id) return null;
  try {
    return await ShowTicketService(id, e.companyId);
  } catch (err) {
    return null;
  }
};

/**
 * Manda texto livre pela conversa do cliente. Fora da janela de 24h do canal
 * oficial NÃO tenta (a Meta recusaria) e devolve o motivo — a tela oferece o
 * link para copiar. Nunca lança.
 */
export const enviarAoCliente = async (e: Delivery, corpo: string): Promise<ResultadoDoEnvio> => {
  try {
    const ticket = await ticketDaEntrega(e);
    if (!ticket) return { enviado: false, motivo: "Cliente sem conversa no CRM." };
    if (ticket.isGroup) return { enviado: false, motivo: "Conversa de grupo." };

    const canal = ticket.whatsapp?.channel;
    if (canalTemJanela(canal)) {
      const ultima = await ultimaEntradaDoTicket(ticket.id, e.companyId);
      if (!janelaAberta(ultima)) {
        return {
          enviado: false,
          motivo: "A janela de 24h da conversa está fechada: copie o link e mande por outro meio."
        };
      }
    }

    await SendWhatsAppMessage({ body: corpo, ticket, autor: AUTOR_SISTEMA });
    return { enviado: true };
  } catch (err: any) {
    logger.warn(`[entrega] ${e.id}: mensagem não saiu — ${err?.message || err}`);
    return { enviado: false, motivo: err?.message || "Falha ao enviar." };
  }
};

const contextoDaMensagem = async (e: Delivery) => {
  const company = await Company.findByPk(e.companyId, { attributes: ["id", "name"] });
  return {
    tipo: e.kind,
    loja: nomeDaLojaParaAssinatura(company?.name),
    motoboy: e.courier?.name || null,
    cliente: e.customerName,
    link: linkDaEntrega(e.publicToken)
  };
};

// ---------- Mudanças de situação ----------

export const iniciarEntrega = async (
  id: number | string,
  companyId: number,
  avisarCliente: boolean
) => {
  const e = await carregarEntrega(id, companyId);
  if (e.status !== "aguardando") throw new AppError("Esta entrega já saiu ou foi encerrada.");
  if (!e.courierId) throw new AppError("Escolha o motoboy antes de iniciar.");

  const [n] = await Delivery.update(
    { status: "a_caminho", startedAt: new Date() },
    { where: { id: e.id, companyId, status: "aguardando" } }
  );
  if (!n) throw new AppError("Esta entrega acabou de ser iniciada por outra pessoa.");

  const atual = await carregarEntrega(e.id, companyId);
  const envio = avisarCliente
    ? await enviarAoCliente(atual, mensagemDeSaida(await contextoDaMensagem(atual)))
    : { enviado: false, motivo: "Aviso desmarcado." };
  avisarTela(companyId, e.id);
  return { entrega: atual, envio };
};

/** "Chegando": automático pela distância, ou à mão. Avisa o cliente uma vez. */
export const marcarChegando = async (e: Delivery, avisarCliente = true) => {
  const [n] = await Delivery.update(
    { status: "chegando", arrivingAt: new Date() },
    { where: { id: e.id, companyId: e.companyId, status: "a_caminho" } }
  );
  if (!n) return null;
  const atual = await carregarEntrega(e.id, e.companyId);
  const envio = avisarCliente
    ? await enviarAoCliente(atual, mensagemChegando(await contextoDaMensagem(atual)))
    : null;
  avisarTela(e.companyId, e.id);
  return { entrega: atual, envio };
};

export const chegandoManual = async (id: number | string, companyId: number) => {
  const e = await carregarEntrega(id, companyId);
  if (e.status !== "a_caminho") throw new AppError("Só dá para marcar 'chegando' com o motoboy a caminho.");
  const r = await marcarChegando(e, true);
  return r || { entrega: await carregarEntrega(id, companyId), envio: null };
};

export const encerrarEntrega = async (
  id: number | string,
  companyId: number,
  como: "concluida" | "cancelada",
  avisarCliente: boolean
) => {
  const e = await carregarEntrega(id, companyId);
  if (STATUS_FINAIS.includes(e.status)) throw new AppError("Esta entrega já foi encerrada.");

  await e.update({ status: como, finishedAt: new Date() });
  const atual = await carregarEntrega(e.id, companyId);
  const envio =
    como === "concluida" && avisarCliente
      ? await enviarAoCliente(atual, mensagemConcluida(await contextoDaMensagem(atual)))
      : null;
  avisarTela(companyId, e.id);
  return { entrega: atual, envio };
};

/**
 * A última localização que o CLIENTE mandou naquela conversa — é o destino
 * mais confiável, e não manda o endereço a serviço de terceiro nenhum.
 */
export const localizacaoDoCliente = async (ticketId: number | string, companyId: number) => {
  const t = await Ticket.findOne({ where: { id: ticketId, companyId }, attributes: ["id"] });
  if (!t) throw new AppError("Atendimento não encontrado.", 404);
  const msgs = await Message.findAll({
    where: {
      companyId,
      ticketId: t.id,
      fromMe: false,
      body: { [Op.like]: "%maps.google.com/maps?q=%" }
    },
    order: [["createdAt", "DESC"]],
    limit: 1,
    attributes: ["body", "createdAt"]
  });
  const c = msgs[0] ? extrairCoordenadas(msgs[0].body) : null;
  return c ? { lat: c.latitude, lng: c.longitude, enviadaEm: msgs[0].createdAt } : null;
};

/** Trajetória do motoboy desde a saída desta entrega (para o mapa). */
export const trajetoDaEntrega = async (e: Delivery, limite = 600) => {
  if (!e.courierId || !e.startedAt) return [];
  const pontos = await CourierPosition.findAll({
    where: {
      courierId: e.courierId,
      recordedAt: {
        [Op.gte]: e.startedAt,
        ...(e.finishedAt ? { [Op.lte]: e.finishedAt } : {})
      }
    },
    order: [["recordedAt", "DESC"]],
    limit: limite,
    attributes: ["lat", "lng", "recordedAt"]
  });
  return pontos.reverse().map(p => [p.lat, p.lng]);
};
