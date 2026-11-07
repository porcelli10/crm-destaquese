import { Op } from "sequelize";
import { getIO } from "../../libs/socket";
import Setting from "../../models/Setting";
import { logger } from "../../utils/logger";
import { estaNaHora } from "../KanbanAutomationServices/recorrencia";
import {
  montarConfigDoLembrete,
  ValoresDoLembrete
} from "../../helpers/lembreteDoKanban";

/**
 * O lembrete diário de "atualize o Kanban". Rodado pelo monitor Bull a cada
 * `INTERVALO_DO_MONITOR_MIN` minutos.
 *
 * ## Por que reaproveita o `estaNaHora` da recorrência
 *
 * A janela de "é agora" é exatamente a mesma do gatilho "Execução recorrente"
 * das automações: `(agora - intervalo, agora]`, no fuso do Brasil, com a virada
 * da meia-noite tratada. O horário cai em UMA passada só — sem marcador de "já
 * avisei hoje" para manter. Duas implementações do mesmo cálculo divergiriam
 * justamente na borda.
 *
 * ## Por que não duplica no deploy start-first
 *
 * Durante a troca há dois backends por ~30 s, mas o job repetível do Bull é
 * único no Redis pela `key`, então o `AvisarLembreteKanbanService` roda uma vez
 * por passada independentemente de quantas réplicas existam.
 *
 * ## Detalhes que não são preferência
 *
 * - **Varre só quem LIGOU**, pelo valor da chave — não itera as empresas todas.
 * - **Emite em `company-<id>-mainchannel`**: o lembrete é para TODO mundo com o
 *   painel aberto (decisão do Fabio), e não carrega nome de contato, então não
 *   há o risco de privacidade que obriga o aviso de coluna a ir por
 *   `user-<id>`.
 * - **`central: true`**: o popup fica no meio da tela e exige fechar — foi o que
 *   se pediu. O `TicketAssignedAlert` já sabe desenhar isso.
 * - **Em série e ordenadas por id**, como os outros monitores: o log de uma
 *   passada fica comparável com o da anterior.
 * - **NUNCA lança**: uma empresa com configuração estranha não derruba o aviso
 *   das outras.
 */
const AvisarLembreteKanbanService = async (
  agora: number = Date.now()
): Promise<void> => {
  // Só as empresas que ligaram o lembrete, pelo valor da chave.
  const ligadas = await Setting.findAll({
    where: { key: "lembreteKanbanAtivo", value: "enabled" },
    attributes: ["companyId"]
  });
  if (!ligadas.length) return;

  const companyIds = Array.from(new Set(ligadas.map(s => s.companyId)));

  // As outras três chaves das empresas ligadas, numa consulta só.
  const demais = await Setting.findAll({
    where: {
      companyId: { [Op.in]: companyIds },
      key: {
        [Op.in]: [
          "lembreteKanbanAtivo",
          "lembreteKanbanHorario",
          "lembreteKanbanDias",
          "lembreteKanbanTexto"
        ]
      }
    }
  });

  const porEmpresa = new Map<number, ValoresDoLembrete>();
  demais.forEach(s => {
    const atual = porEmpresa.get(s.companyId) || {};
    if (s.key === "lembreteKanbanAtivo") atual.ativo = s.value;
    if (s.key === "lembreteKanbanHorario") atual.horario = s.value;
    if (s.key === "lembreteKanbanDias") atual.dias = s.value;
    if (s.key === "lembreteKanbanTexto") atual.texto = s.value;
    porEmpresa.set(s.companyId, atual);
  });

  const io = getIO();

  for (const companyId of companyIds.sort((a, b) => a - b)) {
    try {
      const config = montarConfigDoLembrete(porEmpresa.get(companyId) || {});
      if (!config.ativo) continue; // defensivo; a busca já filtrou

      const gatilho = {
        type: "recurring" as const,
        time: config.time,
        weekdays: config.weekdays
      };
      if (!estaNaHora(gatilho, agora)) continue;

      io.to(`company-${companyId}-mainchannel`).emit(
        `company-${companyId}-kanbanReminder`,
        {
          tipo: "lembreteKanban",
          central: true,
          mensagem: config.texto
        }
      );

      logger.info(
        `[lembreteKanban] aviso enviado (empresa ${companyId}, ${config.time})`
      );
    } catch (err: any) {
      logger.error(
        `[lembreteKanban] falhou na empresa ${companyId}: ${err?.message || err}`
      );
    }
  }
};

export default AvisarLembreteKanbanService;
