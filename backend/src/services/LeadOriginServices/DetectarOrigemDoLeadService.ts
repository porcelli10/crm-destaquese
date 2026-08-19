import { normalizarMarcador, podeSerMarcador } from "../../helpers/marcadorDeOrigem";
import { regrasDaEmpresa } from "./cacheDeRegras";
import AplicarOrigemAoTicketService from "./AplicarOrigemAoTicketService";
import { logger } from "../../utils/logger";

/**
 * O gancho ao vivo: a mensagem que acabou de chegar identifica a origem?
 *
 * Chamado pelos webhooks de entrada de cada canal — o mesmo padrão do
 * `deveAplicarAck`, que também é uma regra só aplicada em quatro lugares. Não
 * fica no `CreateMessageService` porque ele também grava mensagem ENVIADA e é
 * o caminho do histórico importado da Coexistência: 180 dias de conversa
 * antiga passariam pelo detector.
 *
 * ## A ordem dos filtros é o desenho
 *
 * 1. comprimento, em memória, de graça;
 * 2. casamento com as regras, em memória (cache por empresa);
 * 3. só então uma escrita no banco.
 *
 * Invertendo, cada mensagem recebida custaria uma consulta. Como está, o custo
 * de uma mensagem comum é uma conta de comprimento.
 *
 * ## Vale para qualquer mensagem recebida, não só a primeira
 *
 * Saber se é a primeira custaria uma consulta — justamente o que a ordem acima
 * evita. E não precisa: o índice único em `ticketId` faz a primeira valer, e
 * medido na produção 98% dos marcadores já são a 1ª mensagem. Os outros 2% são
 * o mesmo cliente clicando no link de novo, que é origem legítima.
 *
 * Nunca lança.
 */
const DetectarOrigemDoLeadService = async (
  ticketId: number,
  companyId: number,
  corpo?: string | null
): Promise<void> => {
  try {
    if (!ticketId || !companyId) return;
    if (!podeSerMarcador(corpo)) return;

    const regras = await regrasDaEmpresa(companyId);
    if (!regras.size) return;

    const regra = regras.get(normalizarMarcador(corpo));
    if (!regra) return;

    await AplicarOrigemAoTicketService([ticketId], companyId, regra);

    logger.info(
      `Origem do lead: ticket ${ticketId} veio de ${regra.plataforma}${
        regra.campanha ? ` (${regra.campanha})` : ""
      }`
    );
  } catch (err) {
    logger.error(`Falha ao detectar a origem do ticket ${ticketId}: ${err}`);
  }
};

export default DetectarOrigemDoLeadService;
