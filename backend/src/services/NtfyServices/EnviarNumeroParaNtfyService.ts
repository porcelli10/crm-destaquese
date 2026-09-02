import Ticket from "../../models/Ticket";
import Contact from "../../models/Contact";
import NtfyIntegration from "../../models/NtfyIntegration";
import { ehNumeroDiscavel, montarAvisoDeLigacao } from "../../helpers/avisoDeLigacao";
import { publicar } from "./NtfyIntegrationService";
import { logger } from "../../utils/logger";

export type MotivoDoAviso =
  | "sem_integracao"
  | "desligada"
  | "sem_contato"
  | "numero_invalido"
  | "grupo"
  | "recusado_pelo_servidor";

export interface ResultadoDoAviso {
  ok: boolean;
  motivo?: MotivoDoAviso;
  detalhe?: string;
  /** O que foi mandado, para a tela confirmar sem adivinhar. */
  numero?: string;
}

/**
 * Manda o número do lead para o celular de quem vai ligar.
 *
 * ## LANÇA na cara de quem clicou, ao contrário dos avisos automáticos
 *
 * Quase todo aviso deste sistema é best-effort e engole o próprio erro — o
 * registrador da linha do tempo, o webhook de automação, o popup de
 * atribuição — porque eles rodam no meio de outra coisa e um erro ao AVISAR
 * não pode desfazer o que aconteceu.
 *
 * Aqui é o contrário: **o aviso é a ação**. Alguém apertou um botão para
 * receber um número no celular e vai ficar olhando o aparelho. Engolir a
 * falha faria a pessoa esperar uma notificação que nunca vem, e concluir que
 * o telefone está com problema. Por isso o motivo volta e a tela o escreve.
 */
const EnviarNumeroParaNtfyService = async ({
  companyId,
  ticketId
}: {
  companyId: number;
  ticketId: number | string;
}): Promise<ResultadoDoAviso> => {
  const integracao = await NtfyIntegration.findOne({ where: { companyId } });

  if (!integracao) return { ok: false, motivo: "sem_integracao" };
  if (!integracao.active) return { ok: false, motivo: "desligada" };

  /*
   * O `companyId` entra na BUSCA do ticket, nunca numa conferência depois:
   * sem ele, um id solto mandaria o telefone do cliente de outra empresa do
   * CRM para o celular desta. É a mesma régua do motivo de finalização e do
   * contato da cobrança.
   */
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    include: [
      { model: Contact, as: "contact", attributes: ["id", "name", "number"] }
    ]
  });

  if (!ticket?.contact) return { ok: false, motivo: "sem_contato" };

  /*
   * Grupo não tem para quem ligar: o "número" é um jid de grupo. Vale como
   * guarda mesmo não havendo grupo na Cloud API — a conexão Baileys pode
   * voltar, e aí o botão discaria um identificador.
   */
  if (ticket.isGroup) return { ok: false, motivo: "grupo" };

  const numero = ticket.contact.number;

  /*
   * O IGSID do Instagram tem 17 dígitos e passaria por "número" sem esta
   * conferência — e o estrago aqui é visível: a pessoa recebe a notificação,
   * aperta ligar, e o discador abre com algo que não existe.
   */
  if (!ehNumeroDiscavel(numero)) {
    return { ok: false, motivo: "numero_invalido", detalhe: numero };
  }

  const base = (process.env.FRONTEND_URL || "").replace(/\/+$/, "");

  const aviso = montarAvisoDeLigacao({
    nome: ticket.contact.name,
    numero,
    /*
     * Sem `FRONTEND_URL` o botão "Abrir no CRM" simplesmente não é oferecido,
     * em vez de sair como `undefined/tickets/...` — a mesma régua do `{{link}}`
     * da O.S. Um botão que abre um endereço quebrado é pior que nenhum botão.
     */
    urlDoTicket: base ? `${base}/tickets/${ticket.uuid}` : null
  });

  const r = await publicar({
    serverUrl: integracao.serverUrl,
    topic: integracao.topic,
    token: integracao.token,
    ...aviso
  });

  if (!r.ok) {
    logger.warn(
      `[ntfy] empresa ${companyId} — falha ao avisar sobre o ticket ${ticketId}: ${r.erro}`
    );
    return { ok: false, motivo: "recusado_pelo_servidor", detalhe: r.erro };
  }

  /*
   * O NÚMERO NÃO VAI PARA O LOG.
   *
   * Ele é dado pessoal, e o log do container é lido por quem tem acesso à
   * VPS, fica em disco e não expira. O ticket identifica o caso para quem
   * for depurar; quem precisa do número tem o CRM.
   */
  logger.info(
    `[ntfy] empresa ${companyId} — número do ticket ${ticketId} enviado para o tópico`
  );

  return { ok: true, numero: aviso.message };
};

export default EnviarNumeroParaNtfyService;
