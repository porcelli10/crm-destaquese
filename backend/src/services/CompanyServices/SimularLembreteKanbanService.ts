import { fn, col, where as condicao } from "sequelize";
import { getIO } from "../../libs/socket";
import Setting from "../../models/Setting";
import User from "../../models/User";
import AppError from "../../errors/AppError";
import { montarConfigDoLembrete } from "../../helpers/lembreteDoKanban";
import { montarAvisoDoLembrete } from "./AvisarLembreteKanbanService";

/**
 * Manda o lembrete do Kanban, com os números de AGORA, só para UM usuário —
 * para ver como fica antes de ligar (rota `POST /kanban-reminder/simulate`,
 * só super-admin).
 *
 * - Vai para a sala `user-<id>`, nunca para o canal da empresa.
 * - **Não grava `lembreteKanbanUltimoEnvio`**: a simulação não pode virar o
 *   "aviso anterior" do lembrete de verdade.
 * - Funciona com o lembrete desligado: é justamente para ver antes de ligar.
 */
const SimularLembreteKanbanService = async (
  email: string,
  agora: number = Date.now()
) => {
  const alvo = await User.findOne({
    where: condicao(fn("lower", col("email")), String(email || "").trim().toLowerCase()),
    attributes: ["id", "companyId", "email"]
  });
  if (!alvo) throw new AppError("Usuário não encontrado.", 404);

  const linhas = await Setting.findAll({
    where: { companyId: alvo.companyId },
    attributes: ["key", "value"]
  });
  const valor = (k: string) => linhas.find(l => l.key === k)?.value;

  const config = montarConfigDoLembrete({ texto: valor("lembreteKanbanTexto") });
  const { payload, resumo } = await montarAvisoDoLembrete({
    companyId: alvo.companyId,
    texto: config.texto,
    limiarBruto: valor("lembreteKanbanDiasParado"),
    ultimoBruto: valor("lembreteKanbanUltimoEnvio"),
    ignoradasBruto: valor("lembreteKanbanColunasIgnoradas"),
    agora
  });

  getIO()
    .to(`user-${alvo.id}`)
    .emit(`company-${alvo.companyId}-kanbanReminder`, payload);

  return { userId: alvo.id, companyId: alvo.companyId, payload, temResumo: !!resumo };
};

export default SimularLembreteKanbanService;
