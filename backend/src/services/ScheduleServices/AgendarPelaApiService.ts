import { Op } from "sequelize";

import Contact from "../../models/Contact";
import Message from "../../models/Message";
import Schedule from "../../models/Schedule";
import Ticket from "../../models/Ticket";
import { brazilianNumberVariants } from "../../helpers/numeroBrasileiro";

/**
 * O agente de IA agenda uma mensagem para o cliente da conversa (2026-10-28).
 *
 * Caso que trouxe isto: Py Play. O lead não está com os documentos agora
 * ("saio às 17:30") e pede que o link chegue nesse horário ("pode me enviar
 * esse horário? pode acontecer de esquecer"). O agente não tinha como: só
 * respondia "me manda um OK nesse horário", e o lead esquecia.
 *
 * O CRM já sabia agendar — a tela Agendamentos, o `scheduleMonitor` e o envio
 * pelo ticket. Aqui só se abre a porta pela API externa, com três regras:
 *
 * - **O atendimento é o da última mensagem RECEBIDA do contato** (a régua do
 *   `ConexaoDeRespostaService`): é a conexão com a janela aberta e para a qual
 *   o cliente está olhando. O envio agendado sai PELO TICKET, então a conexão
 *   e o canal certos vêm junto.
 * - **`userId` nulo marca o que nasceu pela API.** A tela grava sempre quem
 *   agendou; é isso que deixa o cancelamento do agente apagar só os dele, e
 *   nunca um agendamento que um atendente fez à mão para o mesmo contato.
 * - **UM pendente da API por contato.** Agendar de novo SUBSTITUI o anterior
 *   (o cliente mudou o horário; o turno do agente foi descartado e refeito com
 *   outras palavras). O mesmo texto com horário a menos de 5 min devolve o que
 *   já existe, sem recriar — o retry de rede cai aqui.
 */

/** Antecedência mínima: o monitor olha os próximos 5 min a cada 5 s. */
const MINIMO_MS = 60 * 1000;
/** Teto: agendar para daqui a meses é outro produto (campanha), não conversa. */
const MAXIMO_MS = 30 * 24 * 3600 * 1000;
const MESMO_HORARIO_MS = 5 * 60 * 1000;

interface Request {
  companyId: number;
  telefone: string;
  texto: string;
  /** ISO 8601 com fuso (ex.: 2026-10-28T17:30:00-03:00). */
  enviarEm: string;
  agora?: Date;
}

export type ResultadoAgendar =
  | { ok: true; id: number; enviarEm: string; jaExistia: boolean; substituidos: number }
  | { ok: false; motivo: string; mensagem: string };

const falha = (motivo: string, mensagem: string): ResultadoAgendar => ({
  ok: false,
  motivo,
  mensagem
});

/** O contato do telefone, em qualquer grafia do 9º dígito, NA empresa do token. */
const contatoDoTelefone = (telefone: string, companyId: number) =>
  Contact.findOne({
    where: {
      number: { [Op.in]: brazilianNumberVariants(telefone.replace(/\D/g, "")) },
      companyId
    }
  });

export const agendarPelaApi = async ({
  companyId,
  telefone,
  texto,
  enviarEm,
  agora = new Date()
}: Request): Promise<ResultadoAgendar> => {
  const corpo = (texto || "").trim();
  // O mínimo de 5 é o mesmo da tela (CreateService): texto menor é engano.
  if (corpo.length < 5) {
    return falha("texto_obrigatorio", "Informe o texto da mensagem (mínimo 5 caracteres).");
  }
  if (!(telefone || "").replace(/\D/g, "")) {
    return falha("telefone_obrigatorio", "Informe o telefone do contato.");
  }

  // Exige o fuso na string: "2026-10-28T17:30" sem offset seria lido no fuso
  // do servidor, e um integrador fora de Brasília agendaria na hora errada.
  if (!/(?:Z|[+-]\d{2}:?\d{2})$/.test((enviarEm || "").trim())) {
    return falha("horario_invalido", "Informe enviarEm em ISO 8601 com fuso (ex.: 2026-10-28T17:30:00-03:00).");
  }
  const quando = new Date(enviarEm);
  if (Number.isNaN(quando.getTime())) {
    return falha("horario_invalido", "Horário inválido.");
  }
  const falta = quando.getTime() - agora.getTime();
  if (falta < MINIMO_MS) {
    return falha("horario_passado", "O horário precisa ser pelo menos 1 minuto no futuro.");
  }
  if (falta > MAXIMO_MS) {
    return falha("horario_longe", "O horário pode ser no máximo 30 dias à frente.");
  }

  const contact = await contatoDoTelefone(telefone, companyId);
  if (!contact) {
    return falha("contato_nao_encontrado", "Este telefone não tem conversa no CRM.");
  }

  const tickets = await Ticket.findAll({
    where: { contactId: contact.id, companyId },
    attributes: ["id"],
    order: [["updatedAt", "DESC"]]
  });
  if (!tickets.length) {
    return falha("sem_atendimento", "Este contato não tem atendimento no CRM.");
  }
  const ultimaRecebida = await Message.findOne({
    where: {
      companyId,
      ticketId: { [Op.in]: tickets.map(t => t.id) },
      fromMe: false
    },
    attributes: ["ticketId"],
    order: [["createdAt", "DESC"]]
  });
  const ticketId = ultimaRecebida?.ticketId ?? tickets[0].id;

  const pendentes = await Schedule.findAll({
    where: {
      companyId,
      contactId: contact.id,
      userId: null,
      status: "PENDENTE",
      sentAt: null
    }
  });
  const igual = pendentes.find(
    s =>
      (s.body || "").trim() === corpo &&
      Math.abs(new Date(s.sendAt).getTime() - quando.getTime()) < MESMO_HORARIO_MS
  );
  if (igual) {
    return {
      ok: true,
      id: igual.id,
      enviarEm: new Date(igual.sendAt).toISOString(),
      jaExistia: true,
      substituidos: 0
    };
  }

  const substituidos = pendentes.length
    ? await Schedule.destroy({ where: { id: { [Op.in]: pendentes.map(s => s.id) } } })
    : 0;

  const schedule = await Schedule.create({
    body: corpo,
    sendAt: quando,
    contactId: contact.id,
    companyId,
    ticketId,
    userId: null,
    status: "PENDENTE"
  } as any);

  return { ok: true, id: schedule.id, enviarEm: quando.toISOString(), jaExistia: false, substituidos };
};

/**
 * Cancela os agendamentos PENDENTES que a API criou para o contato — os da
 * tela (com `userId`) ficam. Usado quando o cliente volta antes do horário e o
 * agente já resolve na conversa: sem isto o link chegaria duas vezes.
 */
export const cancelarPelaApi = async ({
  companyId,
  telefone
}: {
  companyId: number;
  telefone: string;
}): Promise<{ ok: true; cancelados: number } | { ok: false; motivo: string; mensagem: string }> => {
  if (!(telefone || "").replace(/\D/g, "")) {
    return { ok: false, motivo: "telefone_obrigatorio", mensagem: "Informe o telefone do contato." };
  }
  const contact = await contatoDoTelefone(telefone, companyId);
  if (!contact) return { ok: true, cancelados: 0 };

  const cancelados = await Schedule.destroy({
    where: {
      companyId,
      contactId: contact.id,
      userId: null,
      status: "PENDENTE",
      sentAt: null
    }
  });
  return { ok: true, cancelados };
};
