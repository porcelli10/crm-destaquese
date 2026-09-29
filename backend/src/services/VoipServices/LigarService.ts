import { Op } from "sequelize";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import User from "../../models/User";
import Call from "../../models/Call";
import VoipIntegration from "../../models/VoipIntegration";
import { ehNumeroDiscavel } from "../../helpers/avisoDeLigacao";
import { numeroParaDirectcall } from "../../helpers/ligacaoPeloCrm";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import { credencialDe } from "./VoipIntegrationService";
import { ligar } from "./directcallApi";
import { emitirLigacao } from "./emitirLigacao";
import { logger } from "../../utils/logger";

export type MotivoDaLigacao =
  | "sem_integracao"
  | "desligada"
  | "credencial_ilegivel"
  | "sem_celular"
  | "sem_contato"
  | "grupo"
  | "numero_invalido"
  | "em_andamento"
  | "recusado_pelo_provedor";

export interface ResultadoDaLigacao {
  ok: boolean;
  motivo?: MotivoDaLigacao;
  detalhe?: string;
  callId?: number;
}

/**
 * Liga para o cliente do atendimento, pela conta Directcall da loja.
 *
 * A Directcall chama PRIMEIRO o celular do atendente (`Users.voipPhone`) e,
 * quando ele atende, chama o cliente. Então quem clicou vai ver o próprio
 * celular tocar — a tela diz isso.
 *
 * ## LANÇA o motivo na cara de quem clicou
 *
 * Como o ntfy: a ligação é a ação. Engolir a falha deixaria a pessoa olhando
 * para um celular que nunca toca.
 *
 * ## A linha nasce ANTES da chamada à Directcall
 *
 * O aviso de status pode chegar em milissegundos, antes de o `callerid` ser
 * gravado. Com a linha já existindo, o segundo caminho do recebimento
 * (origem + destino recentes) acha a ligação mesmo assim. E uma recusa fica
 * registrada como `falhou`, com o motivo — é o que responde "tentei ligar e
 * não aconteceu nada" depois.
 */
const LigarService = async ({
  companyId,
  ticketId,
  userId
}: {
  companyId: number;
  ticketId: number | string;
  userId: number;
}): Promise<ResultadoDaLigacao> => {
  const integracao = await VoipIntegration.findOne({ where: { companyId } });
  if (!integracao) return { ok: false, motivo: "sem_integracao" };
  if (!integracao.active) return { ok: false, motivo: "desligada" };

  const cred = credencialDe(integracao);
  if (!cred) return { ok: false, motivo: "credencial_ilegivel" };

  // O `companyId` entra na BUSCA do usuário e do ticket, nunca numa
  // conferência depois: um id solto ligaria para o cliente de outra empresa.
  const usuario = await User.findOne({
    where: { id: userId, companyId },
    attributes: ["id", "name", "voipPhone"]
  });
  if (!usuario?.voipPhone) return { ok: false, motivo: "sem_celular" };

  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    include: [{ model: Contact, as: "contact", attributes: ["id", "name", "number"] }]
  });
  if (!ticket?.contact) return { ok: false, motivo: "sem_contato" };
  if (ticket.isGroup) return { ok: false, motivo: "grupo" };

  // O IGSID do Instagram (17 dígitos) passaria por "número" sem isto.
  if (!ehNumeroDiscavel(ticket.contact.number)) {
    return { ok: false, motivo: "numero_invalido" };
  }

  const origem = usuario.voipPhone;
  const destino = numeroParaDirectcall(ticket.contact.number);

  /*
   * Duplo clique: a mesma pessoa ligando para o mesmo atendimento há menos de
   * um minuto, com a anterior ainda em curso, é o segundo clique — e ele faria
   * o celular dela tocar duas vezes.
   */
  const emCurso = await Call.findOne({
    where: {
      companyId,
      ticketId: ticket.id,
      userId: usuario.id,
      status: { [Op.in]: ["iniciando", "chamando"] },
      createdAt: { [Op.gte]: new Date(Date.now() - 60 * 1000) }
    }
  });
  if (emCurso) return { ok: false, motivo: "em_andamento", callId: emCurso.id };

  const ligacao = await Call.create({
    companyId,
    ticketId: ticket.id,
    contactId: ticket.contact.id,
    userId: usuario.id,
    provider: "directcall",
    origin: origem,
    destination: destino,
    status: "iniciando"
  } as any);

  try {
    const { callerid } = await ligar(cred, {
      origem,
      destino,
      gravar: integracao.record
    });

    await ligacao.update({ externalId: callerid, status: "chamando" } as any);
  } catch (err: any) {
    const detalhe = err?.message || String(err);
    await ligacao.update({ status: "falhou", failureReason: detalhe } as any);
    // O número não vai para o log: é dado pessoal, e o ticket identifica.
    logger.warn(
      `[voip] empresa ${companyId} — ticket ${ticket.id}: a Directcall recusou a ligação: ${detalhe}`
    );
    emitirLigacao(ligacao);
    return {
      ok: false,
      motivo: "recusado_pelo_provedor",
      detalhe,
      callId: ligacao.id
    };
  }

  /*
   * Só o que a Directcall aceitou vira evento da linha do tempo — é dele que o
   * relatório de vendedores e as Metas contam as ligações.
   */
  RegistrarEventoDoTicketService({
    ticketId: ticket.id,
    companyId,
    type: "call_placed",
    userId: usuario.id,
    payload: { callId: ligacao.id }
  });

  emitirLigacao(ligacao);

  logger.info(`[voip] empresa ${companyId} — ligação ${ligacao.id} (ticket ${ticket.id}) iniciada`);

  return { ok: true, callId: ligacao.id };
};

export default LigarService;
