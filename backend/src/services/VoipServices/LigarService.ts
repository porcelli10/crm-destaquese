import { Op } from "sequelize";

import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import User from "../../models/User";
import Call from "../../models/Call";
import VoipIntegration from "../../models/VoipIntegration";
import { ehNumeroDiscavel } from "../../helpers/avisoDeLigacao";
import { numeroParaDiscagem, paraDiscagemNacional } from "../../helpers/ligacaoPeloCrm";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import { credencialDe, modoDe } from "./VoipIntegrationService";
import { provedor } from "./provedorDeVoz";
import { emitirLigacao } from "./emitirLigacao";
import { logger } from "../../utils/logger";

export type MotivoDaLigacao =
  | "sem_integracao"
  | "desligada"
  | "provedor_indisponivel"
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
  /**
   * Modo `softphone`: o número que o navegador entrega ao MicroSIP pelo link
   * `sip:` — no formato de discagem da linha (0 + DDD + número).
   */
  discar?: string;
}

/**
 * Liga para o cliente do atendimento, pela conta de telefonia da loja.
 *
 * O provedor toca primeiro o celular do atendente (`Users.voipPhone`) e,
 * quando ele atende, chama o cliente.
 *
 * ## LANÇA o motivo na cara de quem clicou
 *
 * Como o ntfy: a ligação é a ação. Engolir a falha deixaria a pessoa olhando
 * para um celular que nunca toca.
 *
 * ## A linha nasce ANTES da chamada ao provedor
 *
 * O aviso de status pode chegar antes de o id da ligação ser gravado; com a
 * linha já existindo, o recebimento a acha por origem + destino. E uma recusa
 * fica registrada como `falhou`, com o motivo.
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

  const p = provedor(integracao.provider);
  if (!p) return { ok: false, motivo: "provedor_indisponivel" };

  const cred = credencialDe(integracao);
  if (!cred) return { ok: false, motivo: "credencial_ilegivel" };

  // O `companyId` entra na BUSCA do usuário e do ticket, nunca numa
  // conferência depois: um id solto ligaria para o cliente de outra empresa.
  const usuario = await User.findOne({
    where: { id: userId, companyId },
    attributes: ["id", "name", "voipPhone"]
  });
  if (!usuario) return { ok: false, motivo: "sem_celular" };

  // No softphone quem disca é o PC do atendente: ramal/celular cadastrado não
  // é exigido. No click2call é ele que toca primeiro.
  const modo = modoDe(integracao);
  if (modo === "api" && !usuario.voipPhone) return { ok: false, motivo: "sem_celular" };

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

  const origem = usuario.voipPhone || "softphone";
  const destino = numeroParaDiscagem(ticket.contact.number);

  // `voipPhone` é ramal ou celular ("aceitar os dois", 2026-09-29) — o
  // provedor recebe como está gravado e formata para a API dele.
  // Duplo clique: a anterior ainda em curso, há menos de um minuto. No
  // softphone a ligação fica "chamando" até o CDR chegar, mesmo já desligada
  // no MicroSIP — ali a trava é só contra o duplo clique (10 s), senão ligar
  // de novo para o mesmo cliente logo depois de desligar é barrado.
  const janelaDoDuploClique = modo === "softphone" ? 10 * 1000 : 60 * 1000;
  const emCurso = await Call.findOne({
    where: {
      companyId,
      ticketId: ticket.id,
      userId: usuario.id,
      status: { [Op.in]: ["iniciando", "chamando"] },
      createdAt: { [Op.gte]: new Date(Date.now() - janelaDoDuploClique) }
    }
  });
  if (emCurso) return { ok: false, motivo: "em_andamento", callId: emCurso.id };

  const ligacao = await Call.create({
    companyId,
    ticketId: ticket.id,
    contactId: ticket.contact.id,
    userId: usuario.id,
    provider: integracao.provider,
    origin: origem,
    destination: destino,
    status: "iniciando"
  } as any);

  if (modo === "softphone") {
    // Nada a pedir ao provedor: a ligação sai do MicroSIP e aparece no
    // relatório (CDR), onde o job a acha pelo destino e pelo horário.
    await ligacao.update({ status: "chamando" } as any);
  } else {
    try {
      const { externalId } = await p.ligar(cred, {
        origem,
        destino,
        gravar: integracao.record
      });
      await ligacao.update({ externalId, status: "chamando" } as any);
    } catch (err: any) {
      const detalhe = err?.message || String(err);
      await ligacao.update({ status: "falhou", failureReason: detalhe } as any);
      // O número não vai para o log: é dado pessoal, e o ticket identifica.
      logger.warn(
        `[voip] empresa ${companyId} — ticket ${ticket.id}: o provedor recusou a ligação: ${detalhe}`
      );
      emitirLigacao(ligacao);
      return { ok: false, motivo: "recusado_pelo_provedor", detalhe, callId: ligacao.id };
    }
  }

  // Só o que o provedor aceitou vira evento — é dele que o relatório de
  // vendedores e as Metas contam as ligações.
  RegistrarEventoDoTicketService({
    ticketId: ticket.id,
    companyId,
    type: "call_placed",
    userId: usuario.id,
    payload: { callId: ligacao.id }
  });

  emitirLigacao(ligacao);
  logger.info(`[voip] empresa ${companyId} — ligação ${ligacao.id} (ticket ${ticket.id}) iniciada`);

  return modo === "softphone"
    ? { ok: true, callId: ligacao.id, discar: paraDiscagemNacional(destino) }
    : { ok: true, callId: ligacao.id };
};

export default LigarService;
