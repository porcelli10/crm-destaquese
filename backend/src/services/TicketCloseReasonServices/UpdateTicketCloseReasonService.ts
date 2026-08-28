import AppError from "../../errors/AppError";
import TicketCloseReason from "../../models/TicketCloseReason";
import { mesmoNome } from "./CreateTicketCloseReasonService";
import {
  ResultadoDoMotivo,
  ehResultadoValido,
  normalizarResultado
} from "../../helpers/resultadoDoMotivo";

interface Request {
  companyId: number;
  reasonId: string | number;
  name?: string;
  active?: boolean;
  position?: number;
  outcome?: ResultadoDoMotivo | string;
}

/**
 * Renomear NÃO reescreve o passado: os atendimentos já fechados guardam o nome
 * copiado no instante do fechamento (`Tickets.closeReason`). O relatório, esse,
 * agrupa pelo VÍNCULO — então corrigir um erro de digitação junta as duas
 * grafias numa barra só, em vez de rachar o gráfico.
 *
 * O `companyId` entra na BUSCA, não só no where do update: sem ele, um id solto
 * deixaria uma empresa renomear o motivo de outra.
 */
const UpdateTicketCloseReasonService = async ({
  companyId,
  reasonId,
  name,
  active,
  position,
  outcome
}: Request): Promise<TicketCloseReason> => {
  const reason = await TicketCloseReason.findOne({
    where: { id: reasonId, companyId }
  });
  if (!reason) throw new AppError("ERR_CLOSE_REASON_NOT_FOUND", 404);

  const dados: any = {};

  if (name !== undefined) {
    const nome = name.trim();
    if (!nome) throw new AppError("ERR_CLOSE_REASON_NAME_REQUIRED");

    const outros = await TicketCloseReason.findAll({ where: { companyId } });
    if (
      outros.some(
        outro => outro.id !== reason.id && mesmoNome(outro.name, nome)
      )
    ) {
      throw new AppError("ERR_CLOSE_REASON_DUPLICATED");
    }
    dados.name = nome;
  }

  if (active !== undefined) dados.active = !!active;

  // Só grava valor CONHECIDO. Um "ganho " com espaço, ou uma string que a tela
  // nunca deveria ter mandado, cairia no padrão e RECLASSIFICARIA o motivo em
  // silêncio — o admin veria a taxa mudar sozinha depois de salvar outra coisa.
  // Ver `normalizarResultado`, que vale na criação, onde não há valor anterior
  // a preservar.
  if (outcome !== undefined && ehResultadoValido(outcome)) {
    dados.outcome = normalizarResultado(outcome);
  }
  if (position !== undefined) dados.position = Number(position) || 0;

  await reason.update(dados);
  return reason;
};

export default UpdateTicketCloseReasonService;
