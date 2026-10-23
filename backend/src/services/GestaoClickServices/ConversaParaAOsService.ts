import fs from "fs";
import path from "path";
import { Op } from "sequelize";
import Message from "../../models/Message";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import FindContactByNumber from "../../helpers/FindContactByNumber";
import { chamarGestaoClick } from "./gestaoClickClient";
import { mesmaCidade, origemDaConversa, OrigemDaConversa } from "../../helpers/gestaoClick";
import { get as lerCache, set as gravarCache } from "../../libs/cache";

/**
 * O que a O.S. aberta pelo agente tira da CONVERSA no CRM (2026-10-23).
 *
 * Fica aqui, e não no agente, porque é aqui que o dado mora: o agente recebe a
 * foto já convertida em texto (ela não fica guardada lá) e não sabe por qual
 * conexão o ticket chegou.
 */

const PASTA_PUBLICA = path.resolve(__dirname, "..", "..", "..", "public");

/** A conversa mais recente do contato: o ticket e a conexão dele. */
const ticketDoTelefone = async (companyId: number, telefone: string) => {
  const contato = await FindContactByNumber(telefone, companyId).catch(() => null);
  if (!contato) return null;
  return Ticket.findOne({
    where: { companyId, contactId: contato.id },
    order: [["updatedAt", "DESC"]],
    include: [{ model: Whatsapp, attributes: ["id", "channel"] }]
  });
};

/**
 * De onde o lead veio, pela primeira mensagem DELE na conversa e pelo canal da
 * conexão. Sem conversa no CRM, WhatsApp (o caminho comum).
 */
export const origemDoTelefone = async (
  companyId: number,
  telefone: string
): Promise<OrigemDaConversa> => {
  try {
    const ticket: any = await ticketDoTelefone(companyId, telefone);
    if (!ticket) return "whatsapp";
    const primeira = await Message.findOne({
      where: { ticketId: ticket.id, fromMe: false },
      order: [["createdAt", "ASC"]],
      attributes: ["body"]
    });
    return origemDaConversa(primeira?.body, ticket.whatsapp?.channel);
  } catch {
    return "whatsapp";
  }
};

/** Fotos que o cliente mandou nas últimas 48 h, até 5, da mais antiga à mais nova. */
export const imagensDoTelefone = async (
  companyId: number,
  telefone: string
): Promise<{ arquivo: Buffer; nome: string }[]> => {
  const ticket: any = await ticketDoTelefone(companyId, telefone).catch(() => null);
  if (!ticket) return [];
  const msgs = await Message.findAll({
    where: {
      companyId,
      contactId: ticket.contactId,
      fromMe: false,
      mediaType: "image",
      createdAt: { [Op.gte]: new Date(Date.now() - 48 * 60 * 60 * 1000) }
    },
    order: [["createdAt", "DESC"]],
    limit: 5
  });

  const fotos: { arquivo: Buffer; nome: string }[] = [];
  for (const m of msgs.reverse()) {
    // O getter devolve a URL pública; o arquivo é o valor cru, na pasta pública.
    const cru = String(m.getDataValue("mediaUrl") || "");
    const nome = path.basename(cru);
    if (!nome) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      fotos.push({ arquivo: await fs.promises.readFile(path.join(PASTA_PUBLICA, nome)), nome: `whatsapp-${nome}` });
    } catch {
      /* arquivo apagado do disco: segue sem ele */
    }
  }
  return fotos;
};

/**
 * O `cidade_id` do GestãoClick (o cadastro de endereço exige o id, não o
 * nome). A lista de cidades do estado vai para o Redis por 30 dias: são
 * ~7 páginas em SP, e a API limita a 3 requisições por segundo.
 */
export const cidadeIdNoGestaoClick = async (
  integracao: GestaoClickIntegration,
  estado: string,
  cidade: string
): Promise<string | null> => {
  const uf = String(estado || "").trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(uf) || !String(cidade || "").trim()) return null;

  const chave = `gestaoclick:cidades:${uf}`;
  let lista: { id: string; nome: string }[] | null = null;
  try {
    const guardada = await lerCache(chave);
    if (guardada) lista = JSON.parse(guardada);
  } catch {
    /* sem Redis: busca */
  }

  if (!lista) {
    const estados = await chamarGestaoClick(integracao, "get", "estados", { params: { limite: 100 } });
    const est = (estados?.data || []).find(
      (e: any) => String(e.sigla || e.uf || "").toUpperCase() === uf
    );
    if (!est) return null;
    lista = [];
    for (let pagina = 1; pagina <= 20; pagina += 1) {
      // eslint-disable-next-line no-await-in-loop
      const r = await chamarGestaoClick(integracao, "get", "cidades", {
        params: { estado_id: est.id, pagina, limite: 100 }
      });
      (r?.data || []).forEach((c: any) => lista.push({ id: String(c.id), nome: String(c.nome) }));
      if (!r?.meta?.proxima_pagina) break;
    }
    await gravarCache(chave, JSON.stringify(lista), "EX", 30 * 24 * 60 * 60).catch(() => undefined);
  }

  return lista.find(c => mesmaCidade(c.nome, cidade))?.id || null;
};
