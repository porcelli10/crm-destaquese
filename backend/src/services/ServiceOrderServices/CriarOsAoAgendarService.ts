import Ticket from "../../models/Ticket";
import TicketCustomField from "../../models/TicketCustomField";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import CriarOsPelaAutomacaoService, { ResultadoDaOs } from "./CriarOsPelaAutomacaoService";
import {
  CHAVE_OS_AO_AGENDAR,
  dataAgendada,
  ehCampoDeAgendamento
} from "../../helpers/agendamentoDoCard";
import { logger } from "../../utils/logger";

interface Request {
  ticketId: number;
  companyId: number;
  /** de onde veio o sinal — vai para o histórico da O.S. e para o log */
  origem: "campo" | "coluna";
  /** a data agendada, quando deu para ler; vira a previsão de entrega */
  dataAgendada?: Date | null;
}

/**
 * O interruptor "criar a O.S. ao agendar", por empresa.
 *
 * Nasce DESLIGADO (`Settings.serviceOrderOnSchedule` ausente): ligado por
 * padrão, um deploy passaria a abrir O.S. em toda empresa em que o agente
 * agenda — e a IBTECH agenda dezenas por semana, sem ser assistência que use
 * O.S.
 *
 * Quem cria é o `CriarOsPelaAutomacaoService`, o mesmo da ação "Criar ordem
 * de serviço" das automações de coluna: a trava de UMA O.S. em andamento por
 * atendimento e o preenchimento pela ficha do cliente vêm de lá. Empresa que
 * já tem a automação na coluna Agendado não ganha duas — a segunda chamada
 * encontra a primeira e desiste.
 *
 * NUNCA lança: roda dentro da gravação do campo e do arrastar do card, e um
 * erro ao abrir a O.S. não pode desfazer o agendamento.
 */
const CriarOsAoAgendarService = async ({
  ticketId,
  companyId,
  origem,
  dataAgendada: dataInformada
}: Request): Promise<ResultadoDaOs | null> => {
  try {
    const ligado = await ListSettingsServiceOne({
      companyId,
      key: CHAVE_OS_AO_AGENDAR
    });
    if (ligado?.value !== "enabled") return null;

    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      attributes: ["id", "contactId"]
    });
    if (!ticket) return null;

    // Quem chamou pela COLUNA não tem a data em mãos: ela está no card, no
    // campo "Data de agendamento" que o agente gravou antes de mover. Sem
    // isto a O.S. 124 da MM IMPORTS nasceu sem previsão com "segunda, 21/09
    // à tarde" gravado a um clique de distância.
    let previsao = dataInformada ?? null;
    if (!previsao) {
      const campos = await TicketCustomField.findAll({
        where: { ticketId: ticket.id, companyId },
        attributes: ["name", "value"]
      });
      const campo = campos.find(f => ehCampoDeAgendamento(f.name));
      previsao = campo ? dataAgendada(campo.value) : null;
    }

    const resultado = await CriarOsPelaAutomacaoService({
      ticketId: ticket.id,
      contactId: ticket.contactId,
      companyId,
      status: "aberto",
      automacao: "Agendamento",
      deliveryForecast: previsao,
      // O agente move o card ANTES de gravar os campos: a O.S. nasce no
      // movimento, vazia, e os campos chegam um segundo depois. Esta chamada
      // completa o que ficou em branco.
      completarExistente: true
    });

    if (!resultado.criada && !resultado.completada?.length) {
      logger.info(
        `[os-ao-agendar] ticket ${ticketId} (empresa ${companyId}, via ${origem}): ${resultado.motivo}`
      );
    }
    return resultado;
  } catch (err: any) {
    logger.error(
      `[os-ao-agendar] falha no ticket ${ticketId} (empresa ${companyId}, via ${origem}): ${err?.message}`
    );
    return null;
  }
};

export default CriarOsAoAgendarService;
