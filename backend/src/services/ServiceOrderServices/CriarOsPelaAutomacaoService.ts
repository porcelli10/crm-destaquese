import { Op } from "sequelize";
import ServiceOrder from "../../models/ServiceOrder";
import ContactAgentField from "../../models/ContactAgentField";
import TicketCustomField from "../../models/TicketCustomField";
import CreateServiceOrderService from "./CreateServiceOrderService";
import { isValidStatus, STATUS_QUE_ENCERRAM } from "./serviceOrderStatus";
import { camposDaOsPelaFicha, CampoDaOs } from "./camposDaOsPelaFicha";
import { emitServiceOrder, reloadServiceOrder } from "./helpers";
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
 * | campo da O.S.   | de onde vem                                              |
 * |-----------------|----------------------------------------------------------|
 * | cliente/telefone| do contato do atendimento (`CreateServiceOrderService`)  |
 * | `reportedIssue` | o texto da ação; sem ele, "Problema relatado" › "Interesse" |
 * | `equipmentType` | "Tipo de equipamento"                                    |
 * | `brand`         | "Marca"                                                  |
 * | `model`         | "Modelo" › "Aparelho/modelo"                             |
 * | `address`       | "Endereço"                                               |
 * | `status`        | o da ação, `aberto` por padrão                           |
 *
 * Os valores saem da ficha do cliente (`ContactAgentFields`, por contato) e,
 * na falta, dos campos do card (`TicketCustomFields`, por atendimento) — a
 * régua e os aliases moram em `camposDaOsPelaFicha`. É lá que "iPhone 11" e
 * "trocar a tela" já estão escritos quando o agente agenda. Sem ler dali, a
 * O.S. nasceria só com o nome e o telefone, e alguém digitaria de novo o que
 * a conversa já disse. Empresa cuja ficha não tem esses campos simplesmente
 * não os preenche — a O.S. nasce do mesmo jeito.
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
  /**
   * Havendo O.S. em andamento, COMPLETA nela o que estiver em branco (tipo,
   * marca, modelo, problema, endereço, previsão) a partir da ficha e do card —
   * nunca por cima do que alguém digitou. Ver "a corrida com o agente" abaixo.
   */
  completarExistente?: boolean;
}

export interface ResultadoDaOs {
  criada: boolean;
  /** os campos que foram preenchidos numa O.S. que já existia */
  completada?: string[];
  serviceOrderId?: number;
  numero?: number;
  motivo?: string;
}

/*
 * A corrida com o agente (2026-09-18, O.S. 127 da MM IMPORTS)
 *
 * Ao agendar, o agente primeiro MOVE o card para "Agendado" e só depois grava
 * os campos — um segundo depois. A O.S. nasceu no movimento, com o card ainda
 * vazio; quando os campos chegaram, já havia O.S. em andamento e a chamada
 * desistia. `completarExistente` fecha isso: a segunda chamada preenche na
 * O.S. o que estiver em branco. Só o que está em branco — o que uma pessoa já
 * digitou na O.S. vale mais do que o que o agente extraiu.
 */
const CAMPOS_COMPLETAVEIS: CampoDaOs[] = [
  "equipmentType",
  "brand",
  "model",
  "reportedIssue",
  "address"
];

// A régua mora em `serviceOrderStatus` desde 2026-09-18, quando a lista de
// atendimentos passou a precisar dela. Reexportada para quem já importava daqui.
export { STATUS_QUE_ENCERRAM };


const CriarOsPelaAutomacaoService = async ({
  ticketId,
  contactId,
  companyId,
  status,
  reportedIssue,
  automacao,
  deliveryForecast,
  completarExistente = false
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
      attributes: [
        "id",
        "number",
        "status",
        "equipmentType",
        "brand",
        "model",
        "reportedIssue",
        "address",
        "deliveryForecast"
      ],
      order: [["id", "DESC"]]
    });

    if (emAndamento && !completarExistente) {
      return {
        criada: false,
        serviceOrderId: emAndamento.id,
        numero: emAndamento.number,
        motivo: `o atendimento já tem a O.S. nº ${emAndamento.number} em andamento (${emAndamento.status})`
      };
    }

    const [ficha, card] = await Promise.all([
      ContactAgentField.findAll({
        where: { contactId, companyId },
        attributes: ["name", "value"]
      }),
      TicketCustomField.findAll({
        where: { ticketId, companyId },
        attributes: ["name", "value"]
      })
    ]);
    const campos = camposDaOsPelaFicha(
      ficha.map(f => ({ name: f.name, value: f.value })),
      (card || []).map(f => ({ name: f.name, value: f.value }))
    );

    if (emAndamento) {
      const preencher: Record<string, unknown> = {};
      for (const campo of CAMPOS_COMPLETAVEIS) {
        const atual = (emAndamento as any)[campo];
        const novo = campos[campo];
        if (novo && !(atual && String(atual).trim())) preencher[campo] = novo;
      }
      if (deliveryForecast && !emAndamento.deliveryForecast) {
        preencher.deliveryForecast = deliveryForecast;
      }
      const completada = Object.keys(preencher);
      if (completada.length) {
        await emAndamento.update(preencher);
        try {
          const atualizada = await reloadServiceOrder(emAndamento.id);
          emitServiceOrder(companyId, "update", atualizada);
        } catch (err: any) {
          // Sem socket (script de linha de comando) a gravação já valeu; quem
          // está com a tela aberta vê no F5.
          logger.warn(`KanbanAutomation: O.S. completada sem aviso na tela: ${err?.message}`);
        }
        logger.info(
          `KanbanAutomation: O.S. nº ${emAndamento.number} completada (${completada.join(", ")}) no ticket ${ticketId} (empresa ${companyId})`
        );
      }
      return {
        criada: false,
        completada,
        serviceOrderId: emAndamento.id,
        numero: emAndamento.number,
        motivo: completada.length
          ? `a O.S. nº ${emAndamento.number} já existia; preenchidos: ${completada.join(", ")}`
          : `o atendimento já tem a O.S. nº ${emAndamento.number} em andamento (${emAndamento.status})`
      };
    }

    const statusInicial =
      status && isValidStatus(String(status)) ? String(status) : "aberto";

    const os = await CreateServiceOrderService({
      companyId,
      ticketId,
      contactId,
      status: statusInicial,
      reportedIssue: (reportedIssue || "").trim() || campos.reportedIssue,
      equipmentType: campos.equipmentType,
      brand: campos.brand,
      model: campos.model,
      address: campos.address,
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
