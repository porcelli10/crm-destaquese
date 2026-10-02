import Ticket from "../../models/Ticket";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import ControlarAgenteDeIaService from "./ControlarAgenteDeIaService";
import UpdateTicketService from "./UpdateTicketService";
import RemoverEtiquetaDeSuporteService from "./RemoverEtiquetaDeSuporteService";
import { logger } from "../../utils/logger";

/**
 * Chave por empresa. Vazia ou diferente de "enabled" = desligado: o
 * `/encerrar` sai para o cliente como qualquer texto, que é o comportamento
 * de sempre.
 */
export const CHAVE_COMANDO_ENCERRAR = "comandoEncerrarDevolveAgente";

/** O comando, fixo para todas as empresas. */
export const COMANDO_ENCERRAR = "/encerrar";

/**
 * O texto digitado no painel é o comando `/encerrar`?
 *
 * O painel antepõe a assinatura do atendente (`*Fulano:*\n`) quando "Assinar"
 * está ligado — ela é ignorada. Fora isso, tem que ser SÓ o comando (caixa e
 * espaços nas pontas não importam): "/encerrar amanhã" é texto para o cliente.
 */
export const ehComandoEncerrar = (body: unknown): boolean => {
  if (typeof body !== "string") return false;
  const semAssinatura = body.replace(/^\s*\*[^*\n]{1,80}:\*\s*\n/, "");
  return semAssinatura.trim().toLowerCase() === COMANDO_ENCERRAR;
};

interface Resultado {
  /** Era o comando com o recurso ligado — NADA deve ir para o WhatsApp. */
  interceptado: boolean;
  /** Voltou para a fila / o pedido de retomada saiu para o agente? */
  despachado?: boolean;
  /** Por que não saiu (vai para o aviso na tela do atendente). */
  motivo?: string;
}

/**
 * `/encerrar` no painel devolve o atendimento para a aba **FixIA** e o contato
 * ao agente de IA, **sem mandar nada ao cliente**.
 *
 * ## Por que no CRM e não no agente
 *
 * O agente já aceita uma "mensagem padrão de despausar" (`msgDespausar`), mas
 * ela só chega lá como `fromMe` — DEPOIS de o WhatsApp entregar ao cliente.
 * Um comando que o cliente não pode ver só existe se for barrado antes do
 * envio, e o envio do painel passa por aqui.
 *
 * ## É o botão "Devolver para a fila", digitado
 *
 * Atendimento `open` (aba Equipe) vai pelo `UpdateTicketService` com
 * `status: "pending", userId: null` — o mesmo do botão. É ele que tira a
 * etiqueta de Suporte, move o card na tela de todo mundo, escreve "Fulano
 * devolveu o atendimento" na linha do tempo e dispara `ticket.returned`, o
 * evento que RETOMA o agente. Não finaliza (decisão do Fabio, 2026-10-02).
 *
 * Atendimento que já é `pending` não tem transição, então o
 * `ticket.returned` não sairia: tira a etiqueta de Suporte (se estiver lá,
 * vai para FixIA) e retoma o agente pelo `agent.resume`
 * (`ControlarAgenteDeIaService`, o da automação do Kanban). Mesmo para
 * qualquer outro status — o pedido mínimo é soltar o robô.
 *
 * ## Detalhes
 *
 * - **Por empresa, nasce desligado.** Ligar muda o significado de um texto que
 *   hoje sai para o cliente.
 * - **Interceptado mesmo se a devolução falhar.** O atendente digitou um
 *   comando; mandar "/encerrar" ao cliente seria o pior dos dois mundos. O
 *   motivo volta para o painel avisar.
 * - **NUNCA lança.** Erro lendo a configuração = desligado (o texto segue o
 *   caminho normal).
 */
const ComandoEncerrarService = async (
  ticket: Ticket,
  companyId: number,
  userId: number | null,
  body: unknown
): Promise<Resultado> => {
  if (!ehComandoEncerrar(body)) return { interceptado: false };

  try {
    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_COMANDO_ENCERRAR
    });
    if (setting?.value !== "enabled") return { interceptado: false };
  } catch (erro: any) {
    logger.warn(
      `[/encerrar] não leu a configuração (empresa ${companyId}): ${erro?.message}`
    );
    return { interceptado: false };
  }

  try {
    if (ticket.status === "open") {
      const resultado = await UpdateTicketService({
        ticketData: { status: "pending", userId: null },
        ticketId: ticket.id,
        companyId,
        actionUserId: userId ? String(userId) : null
      });
      // O UpdateTicketService engole o próprio erro e devolve undefined.
      if (resultado?.ticket?.status !== "pending") {
        return {
          interceptado: true,
          despachado: false,
          motivo: "o atendimento não voltou para a fila"
        };
      }
      logger.info(
        `[/encerrar] ticket ${ticket.id} devolvido para FixIA (empresa ${companyId}, usuário ${userId})`
      );
      return { interceptado: true, despachado: true };
    }

    if (ticket.status === "pending") {
      await RemoverEtiquetaDeSuporteService({ ticketId: ticket.id, companyId });
    }
  } catch (erro: any) {
    logger.warn(`[/encerrar] falhou no ticket ${ticket.id}: ${erro?.message}`);
    return { interceptado: true, despachado: false, motivo: "erro inesperado" };
  }

  const r = await ControlarAgenteDeIaService({
    ticketId: ticket.id,
    companyId,
    acao: "retomar",
    automacao: "comando /encerrar"
  });

  return { interceptado: true, despachado: r.despachado, motivo: r.motivo };
};

export default ComandoEncerrarService;
