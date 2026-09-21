import { Op } from "sequelize";
import Task from "../../models/Task";
import { whereDaLista } from "./ListarTarefasService";

/**
 * Os dois números do menu: quantas das MINHAS tarefas estão vencidas e
 * quantas ainda vencem hoje. Duas contagens sobre o mesmo `where` da lista —
 * a régua de "minhas" e de "hoje" é uma só, senão o badge diria 3 e a aba
 * mostraria 2.
 */
const ResumoDeTarefasService = async (
  companyId: number,
  actorId: number,
  agora: Date = new Date()
): Promise<{ vencidas: number; hoje: number }> => {
  const whereVencidas = whereDaLista({
    companyId,
    actorId,
    situacao: "vencidas",
    agora
  });

  // "Hoje" no badge é só o que AINDA não passou: o que já venceu hoje está
  // no outro número, e contar nos dois somaria em dobro.
  const whereHoje: any = whereDaLista({
    companyId,
    actorId,
    situacao: "hoje",
    agora
  });
  const fimDoDia = whereHoje.dueAt[Op.lt];
  whereHoje.dueAt = { [Op.gte]: agora, [Op.lt]: fimDoDia };

  const [vencidas, hoje] = await Promise.all([
    Task.count({ where: whereVencidas }),
    Task.count({ where: whereHoje })
  ]);
  return { vencidas, hoje };
};

export default ResumoDeTarefasService;
