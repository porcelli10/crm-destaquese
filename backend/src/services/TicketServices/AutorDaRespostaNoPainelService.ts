import Ticket from "../../models/Ticket";
import User from "../../models/User";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import { autorUsuario, AutorDaMensagem } from "../../helpers/autorDaMensagem";
import { logger } from "../../utils/logger";
import { ehParticipante } from "./EhParticipanteDoTicket";

/**
 * Chave por empresa. Ausente ou diferente de "enabled" = desligado, que é o
 * comportamento de sempre: quem aceita é quem está logado, e a mensagem é de
 * quem está logado.
 */
export const CHAVE_ESCOLHER_ATENDENTE = "escolherAtendenteAoAceitar";

/**
 * De quem é a resposta digitada no painel.
 *
 * ## Por que existe (2026-09-28)
 *
 * Há lojas com UM computador só, e um login aberto nele o dia inteiro. Com o
 * interruptor "Escolher o atendente ao aceitar" ligado, o botão Aceitar
 * pergunta QUEM vai atender, e o atendimento fica no nome dessa pessoa — mas
 * o token continua sendo o do login do balcão. Sem esta regra, toda resposta
 * sairia creditada a esse login: o selo da conversa, o relatório "celular ×
 * CRM" por atendente e o `Messages.userId` diriam o nome de quem está logado,
 * não de quem respondeu, e a escolha feita no Aceitar não valeria para nada
 * além do card.
 *
 * Com o interruptor ligado, a resposta é do **dono do atendimento**.
 *
 * ## Detalhes que não são preferência
 *
 * - **Desligado, nada muda** — nem uma consulta a mais além da leitura do
 *   interruptor. Numa loja com um computador por pessoa, creditar ao dono do
 *   ticket seria errado: um supervisor escrevendo numa conversa de outra
 *   pessoa escreveu ele mesmo.
 * - **Sem dono, ou o dono é quem está logado: o logado.** É o caso de sempre.
 * - **O dono tem de ser da MESMA empresa**, conferido no banco. O
 *   `PUT /tickets/:id` não valida o `userId` do corpo, e sem esta conferência
 *   um id solto gravado no ticket faria as mensagens desta empresa saírem
 *   creditadas a um usuário de outro cliente do CRM.
 * - **NUNCA lança.** Roda antes de a mensagem sair; um erro ao DECIDIR o
 *   crédito não pode impedir o envio. Na dúvida, vale o logado — que é o que
 *   valia antes disto existir.
 */
const AutorDaRespostaNoPainelService = async (
  ticket: Pick<Ticket, "id" | "userId">,
  usuarioLogadoId: number,
  companyId: number
): Promise<AutorDaMensagem> => {
  const padrao = autorUsuario(usuarioLogadoId);

  const dono = Number(ticket?.userId) || null;
  if (!dono || dono === usuarioLogadoId) return padrao;

  try {
    const setting = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_ESCOLHER_ATENDENTE
    });
    if (setting?.value !== "enabled") return padrao;

    // O participante (2026-12-04) escreve em nome próprio, não do dono.
    if (await ehParticipante(ticket.id, usuarioLogadoId)) return padrao;

    const existe = await User.count({ where: { id: dono, companyId } });
    if (!existe) return padrao;

    return autorUsuario(dono);
  } catch (erro: any) {
    logger.warn(
      `[escolherAtendente] não consegui decidir o autor no ticket ${ticket?.id}: ${erro?.message}`
    );
    return padrao;
  }
};

export default AutorDaRespostaNoPainelService;
