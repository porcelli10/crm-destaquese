import { Op } from "sequelize";
import Tag from "../../models/Tag";
import TicketTag from "../../models/TicketTag";
import { logger } from "../../utils/logger";

/**
 * O cliente volta a escrever num atendimento FECHADO e o agente de IA está
 * calado nele: o atendimento reabre direto no SUPORTE (2026-11-10).
 *
 * ## O buraco
 *
 * Reabrir põe o ticket em `pending` sem dono (`FindOrCreateTicketService`), e
 * `pending` sem etiqueta é a aba FixIA — a fila de quem o ROBÔ atende. Com o
 * agente pausado naquele contato, ninguém responde: a equipe não olha a FixIA
 * e o robô não fala. A conversa some dos dois lados.
 *
 * Caso RC Tech (empresa 52), 5511999524042, 09–10/11: o card foi para
 * "Orçamento enviado", cuja automação pausa o agente (02/11). O atendente
 * finalizou o ticket em 06/11 — a pausa da COLUNA não sai com o fechamento,
 * por desenho. O cliente respondeu ao aviso da Logística ("Olá", "?", "Bom
 * dia", o PDF da O.S.) por 22 horas sem resposta, até alguém achar a conversa
 * por acaso. No mesmo dia eram 16 leads da RC Tech assim, e a auditoria da
 * Smart Pro de 09/11 contou 41 em silêncio total pelo mesmo motivo.
 *
 * ## Como o CRM sabe que o agente está calado
 *
 * Pelas etiquetas do PRÓPRIO atendimento — elas sobrevivem ao fechamento,
 * porque reabrir reaproveita a mesma linha:
 *
 * - **"IA Pausada"**: o agente a põe ao ser pausado e a tira ao ser retomado.
 *   Se o fechamento o tivesse retomado, ela já teria saído. Ficou = o agente
 *   não vai responder.
 * - **coluna ou etiqueta com `manterAgentePausado`** (a régua do
 *   `AgenteTravadoPelaColunaService`): nenhuma porta de retomada passa.
 *
 * ## Por que o Suporte, e não "retomar o agente"
 *
 * A pausa foi uma decisão de alguém (a coluna, o atendente). Soltar o robô por
 * conta própria desfaria essa decisão; mandar para o Suporte só garante que uma
 * PESSOA veja — que é o que a pausa pressupõe. O `EnviarParaSuporteService` já
 * faz tudo: etiqueta, linha do tempo, aviso no painel e automações "ao entrar".
 *
 * ## Detalhes que não são preferência
 *
 * - **Só mensagem RECEBIDA.** Avisos que a loja manda (O.S., cobrança,
 *   template, campanha) também reabrem o ticket, com `unreadMessages = 0`; o
 *   chamador filtra por isso. Mandar um aviso nosso para o Suporte encheria a
 *   fila de conversa que ninguém precisa responder.
 * - **Só na REABERTURA.** Ticket já `pending`/`open` não passa por aqui: aberto
 *   tem dono, e pendente já está numa fila que alguém escolheu.
 * - **Na dúvida, NÃO manda** e nunca lança: está no caminho de toda mensagem
 *   recebida, e uma falha de banco não pode derrubar a gravação da mensagem.
 */

/** O nome da etiqueta que o agente de IA põe em si mesmo ao ser pausado. */
export const NOME_ETIQUETA_IA_PAUSADA = "ia pausada";

/** PURO: alguma destas etiquetas diz que o agente está calado no atendimento? */
export const etiquetasCalamOAgente = (
  etiquetas: Array<{ name?: string | null; manterAgentePausado?: boolean | null }>
): boolean =>
  etiquetas.some(
    e =>
      Boolean(e?.manterAgentePausado) ||
      String(e?.name ?? "")
        .trim()
        .toLowerCase() === NOME_ETIQUETA_IA_PAUSADA
  );

/** O agente de IA está calado neste atendimento? Nunca lança; na dúvida, não. */
export const agenteCaladoNoAtendimento = async (
  companyId: number,
  ticketId: number
): Promise<boolean> => {
  try {
    const linhas: any[] = await TicketTag.findAll({
      where: { ticketId },
      attributes: ["ticketId"],
      include: [
        {
          model: Tag,
          attributes: ["name", "manterAgentePausado"],
          required: true,
          where: {
            companyId,
            [Op.or]: [
              { manterAgentePausado: true },
              { name: { [Op.iLike]: NOME_ETIQUETA_IA_PAUSADA } }
            ]
          }
        }
      ]
    });
    return etiquetasCalamOAgente(linhas.map(l => l.tag ?? l.Tag ?? {}));
  } catch (erro: any) {
    logger.warn(
      `[suporte] não consegui conferir se o agente está calado no ticket ${ticketId} ` +
        `(empresa ${companyId}): ${erro?.message || erro}`
    );
    return false;
  }
};

/**
 * Atendimento recém-reaberto por mensagem do cliente: se o agente está calado
 * nele, manda para o Suporte. Devolve se mandou. NUNCA rejeita.
 */
const SuporteAoReabrirComAgenteCaladoService = async (
  companyId: number,
  ticketId: number
): Promise<boolean> => {
  try {
    if (!(await agenteCaladoNoAtendimento(companyId, ticketId))) return false;

    // Import tardio: o EnviarParaSuporteService puxa o UpdateTicketService, e
    // este arquivo é carregado pelo FindOrCreateTicketService — no topo, o ciclo
    // faria um dos módulos nascer `undefined` conforme a ordem de carga.
    const EnviarParaSuporteService = (await import("./EnviarParaSuporteService"))
      .default;
    const { entrou } = await EnviarParaSuporteService({ ticketId, companyId });

    logger.info(
      `[suporte] ticket ${ticketId} (empresa ${companyId}) reaberto pelo cliente com o agente ` +
        `calado — ${entrou ? "enviado ao suporte" : "já estava no suporte"}`
    );
    return true;
  } catch (erro: any) {
    logger.warn(
      `[suporte] ticket ${ticketId} reaberto com o agente calado NÃO foi para o suporte ` +
        `(empresa ${companyId}): ${erro?.message || erro}`
    );
    return false;
  }
};

export default SuporteAoReabrirComAgenteCaladoService;
