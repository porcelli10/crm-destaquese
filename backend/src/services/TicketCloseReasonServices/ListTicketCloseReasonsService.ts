import TicketCloseReason from "../../models/TicketCloseReason";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne";

export const CHAVE_DA_EXIGENCIA = "closeReasonRequired";

interface Request {
  companyId: number;
  // O modal de finalizar pede só os ativos; a tela de cadastro pede todos.
  incluirInativos?: boolean;
}

export interface ListaDeMotivos {
  reasons: TicketCloseReason[];
  required: boolean;
}

/**
 * Os motivos da empresa e SE o motivo é obrigatório ao finalizar.
 *
 * As duas coisas vêm juntas de propósito: quem pergunta uma sempre precisa da
 * outra, e a exigência não é só o interruptor — ela depende também de existir
 * motivo cadastrado (ver `motivoEhObrigatorio`).
 */
const ListTicketCloseReasonsService = async ({
  companyId,
  incluirInativos = false
}: Request): Promise<ListaDeMotivos> => {
  const reasons = await TicketCloseReason.findAll({
    where: {
      companyId,
      ...(incluirInativos ? {} : { active: true })
    },
    order: [
      ["position", "ASC"],
      ["name", "ASC"]
    ]
  });

  const ativos = reasons.filter(reason => reason.active);

  return {
    reasons,
    required: await motivoEhObrigatorio(companyId, ativos.length)
  };
};

/**
 * Exigir motivo nasce LIGADO, e o interruptor por empresa
 * (`Settings.closeReasonRequired = "disabled"`) desliga. Motivo opcional na
 * prática vira motivo vazio, e aí o relatório não responde nada.
 *
 * **Mas a exigência é vazia enquanto não houver motivo cadastrado.** Sem esta
 * condição, o sistema subiria com o interruptor ligado, nenhuma empresa com
 * lista montada, e NINGUÉM conseguiria finalizar atendimento nenhum — a fila
 * inteira travada por uma configuração que ainda não existia. Assim que o admin
 * cadastra o primeiro motivo, a exigência passa a valer sozinha.
 */
export const motivoEhObrigatorio = async (
  companyId: number,
  quantosMotivosAtivos?: number
): Promise<boolean> => {
  const setting = await ListSettingsServiceOne({
    companyId,
    key: CHAVE_DA_EXIGENCIA
  });

  if (setting?.value === "disabled") return false;

  const ativos =
    quantosMotivosAtivos !== undefined
      ? quantosMotivosAtivos
      : await TicketCloseReason.count({ where: { companyId, active: true } });

  return ativos > 0;
};

export default ListTicketCloseReasonsService;
