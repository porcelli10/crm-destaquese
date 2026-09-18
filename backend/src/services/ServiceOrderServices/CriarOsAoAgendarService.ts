import Ticket from "../../models/Ticket";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";
import CriarOsPelaAutomacaoService, { ResultadoDaOs } from "./CriarOsPelaAutomacaoService";
import { CHAVE_OS_AO_AGENDAR } from "../../helpers/agendamentoDoCard";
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
  dataAgendada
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

    const resultado = await CriarOsPelaAutomacaoService({
      ticketId: ticket.id,
      contactId: ticket.contactId,
      companyId,
      status: "aberto",
      automacao: "Agendamento",
      deliveryForecast: dataAgendada ?? null
    });

    if (!resultado.criada) {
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
