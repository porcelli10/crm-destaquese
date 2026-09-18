import { Op } from "sequelize";
import ServiceOrder from "../../models/ServiceOrder";
import ContactAgentField from "../../models/ContactAgentField";
import CreateServiceOrderService from "./CreateServiceOrderService";
import { isValidStatus, STATUS_QUE_ENCERRAM } from "./serviceOrderStatus";
import { chaveDeCampo } from "../ContactAgentFieldServices/fichaDoAgente";
import { logger } from "../../utils/logger";

/**
 * A ação "Criar ordem de serviço" da automação do Kanban.
 *
 * O card entra na coluna (Agendado, Aparelho na loja...) e a O.S. nasce
 * amarrada ao atendimento e ao contato, sem ninguém abrir o modal. Pedido do
 * Fabio em 2026-09-11: "quando o cliente for para a coluna agendado, criar
 * uma O.S. automaticamente".
 *
 * ## Uma O.S. em andamento por atendimento, e a trava é o próprio banco
 *
 * Arrastar o card para fora e de volta — ou uma automação `on_enter` numa
 * coluna por onde o mesmo lead passa duas vezes — criaria duas O.S. para o
 * mesmo conserto, e a segunda apareceria no balcão como um serviço que
 * ninguém pediu. Por isso: **havendo O.S. deste atendimento que ainda não
 * terminou (`concluido` / `reprovado`), não cria outra**, e o motivo fica
 * registrado na execução com o número dela.
 *
 * O.S. já encerrada NÃO trava: o mesmo cliente volta meses depois com outro
 * aparelho, no mesmo atendimento (um ticket por contato por conexão, que só
 * reabre), e esse é um conserto novo.
 *
 * ## O que preenche, e de onde
 *
 * | campo da O.S.   | de onde vem                                            |
 * |-----------------|--------------------------------------------------------|
 * | cliente/telefone| do contato do atendimento (`CreateServiceOrderService`)|
 * | `reportedIssue` | o texto da ação; sem ele, a ficha "Interesse"          |
 * | `model`         | a ficha "Aparelho/modelo"                              |
 * | `address`       | a ficha "Endereço"                                     |
 * | `status`        | o da ação, `aberto` por padrão                         |
 *
 * A ficha é a segunda memória que o agente de IA e a equipe dividem
 * (`ContactAgentFields`); é lá que "iPhone 11" e "trocar a tela" já estão
 * escritos quando o agente agenda. Sem ler dali, a O.S. nasceria só com o
 * nome e o telefone, e alguém digitaria de novo o que a conversa já disse.
 * Os nomes dos campos são os `CAMPOS_SUGERIDOS`; empresa que renomeou a
 * ficha simplesmente não preenche esses três — a O.S. nasce do mesmo jeito.
 *
 * ## Nunca lança
 *
 * Roda no meio da fila de ações, entre mandar template e mover card: uma
 * falha ao abrir a O.S. não pode desfazer a troca de coluna nem derrubar a
 * ação seguinte. Devolve `{ criada, motivo }` para a execução registrar.
 */

interface Request {
  ticketId: number;
  contactId?: number | null;
  companyId: number;
  /** Status inicial da O.S.; fora da lista cai em `aberto`. */
  status?: string | null;
  /** O "problema relatado" escrito na ação. */
  reportedIssue?: string | null;
  /** Nome da automação, para o histórico da O.S. dizer quem a abriu. */
  automacao?: string | null;
  /** Previsão de entrega — a data agendada, quando a O.S. nasce de um agendamento. */
  deliveryForecast?: Date | null;
}

export interface ResultadoDaOs {
  criada: boolean;
  serviceOrderId?: number;
  numero?: number;
  motivo?: string;
}

// A régua mora em `serviceOrderStatus` desde 2026-09-18, quando a lista de
// atendimentos passou a precisar dela. Reexportada para quem já importava daqui.
export { STATUS_QUE_ENCERRAM };

const CAMPO_APARELHO = chaveDeCampo("Aparelho/modelo");
const CAMPO_ENDERECO = chaveDeCampo("Endereço");
const CAMPO_INTERESSE = chaveDeCampo("Interesse");

const valorDaFicha = (
  ficha: Array<{ name: string; value: string }>,
  chave: string
): string | undefined => {
  const campo = ficha.find(f => chaveDeCampo(f.name) === chave);
  const valor = campo?.value?.trim();
  return valor || undefined;
};

const CriarOsPelaAutomacaoService = async ({
  ticketId,
  contactId,
  companyId,
  status,
  reportedIssue,
  automacao,
  deliveryForecast
}: Request): Promise<ResultadoDaOs> => {
  try {
    if (!contactId) {
      return { criada: false, motivo: "o atendimento não tem contato" };
    }

    // O companyId entra na BUSCA: um ticketId solto não pode enxergar a O.S.
    // de outra empresa e concluir que "já existe".
    const emAndamento = await ServiceOrder.findOne({
      where: {
        ticketId,
        companyId,
        status: { [Op.notIn]: STATUS_QUE_ENCERRAM }
      },
      attributes: ["id", "number", "status"],
      order: [["id", "DESC"]]
    });

    if (emAndamento) {
      return {
        criada: false,
        serviceOrderId: emAndamento.id,
        numero: emAndamento.number,
        motivo: `o atendimento já tem a O.S. nº ${emAndamento.number} em andamento (${emAndamento.status})`
      };
    }

    const ficha = await ContactAgentField.findAll({
      where: { contactId, companyId },
      attributes: ["name", "value"]
    });

    const statusInicial =
      status && isValidStatus(String(status)) ? String(status) : "aberto";

    const os = await CreateServiceOrderService({
      companyId,
      ticketId,
      contactId,
      status: statusInicial,
      reportedIssue:
        (reportedIssue || "").trim() || valorDaFicha(ficha, CAMPO_INTERESSE),
      model: valorDaFicha(ficha, CAMPO_APARELHO),
      address: valorDaFicha(ficha, CAMPO_ENDERECO),
      ...(deliveryForecast ? { deliveryForecast } : {}),
      // Sem usuário: quem abriu foi a automação, e o histórico da O.S. tem de
      // dizer isso em vez de ficar em branco.
      openedByName: automacao ? `Automação «${automacao}»` : "Automação do Kanban"
    });

    logger.info(
      `KanbanAutomation: O.S. nº ${os.number} criada pela automação "${automacao ?? ""}" no ticket ${ticketId} (empresa ${companyId})`
    );

    return { criada: true, serviceOrderId: os.id, numero: os.number };
  } catch (err: any) {
    logger.error(
      `KanbanAutomation: falha ao criar O.S. no ticket ${ticketId} (empresa ${companyId}): ${err?.message}`
    );
    return { criada: false, motivo: err?.message || "erro ao criar a O.S." };
  }
};

export default CriarOsPelaAutomacaoService;
