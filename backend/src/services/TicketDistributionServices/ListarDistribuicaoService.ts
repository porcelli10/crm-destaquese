import TicketDistributionRule from "../../models/TicketDistributionRule";
import User from "../../models/User";
import { percentuaisDoRateio } from "../../helpers/distribuicaoPorPeso";

export interface LinhaDoRateio {
  userId: number;
  userName: string | null;
  weight: number;
  active: boolean;
  assignedCount: number;
  lastAssignedAt: Date | null;
  /** Calculado, nunca guardado — ver `percentuaisDoRateio`. */
  percentual: number;
}

/**
 * A régua de rateio da empresa, já com o percentual calculado.
 *
 * **O percentual é calculado no SERVIDOR**, e não somado na tela. É o mesmo
 * número que o admin usa para decidir e que o sorteio obedece; duas contas
 * separadas divergiriam no arredondamento, e a tela diria "33,3%" numa linha
 * enquanto a régua entrega um em cada três.
 *
 * A ordem é por peso decrescente e depois por nome: a régua é lida de cima
 * para baixo, e quem mais recebe é o que se procura primeiro. Ordenar pelo id
 * deixaria a leitura na ordem em que as pessoas foram cadastradas, que não
 * quer dizer nada.
 */
const ListarDistribuicaoService = async (
  companyId: number
): Promise<LinhaDoRateio[]> => {
  const linhas = await TicketDistributionRule.findAll({
    where: { companyId },
    include: [{ model: User, attributes: ["id", "name"] }],
    order: [["weight", "DESC"]]
  });

  const percentuais = percentuaisDoRateio(
    linhas
      .filter(l => l.active)
      .map(l => ({
        userId: l.userId,
        weight: l.weight,
        assignedCount: l.assignedCount
      }))
  );

  return linhas
    .map(l => ({
      userId: l.userId,
      userName: l.user?.name ?? null,
      weight: l.weight,
      active: l.active,
      assignedCount: l.assignedCount,
      lastAssignedAt: l.lastAssignedAt,
      // Linha desativada mostra 0: ela não concorre, e um percentual ali
      // afirmaria uma fatia que ela não recebe.
      percentual: l.active ? percentuais[l.userId] ?? 0 : 0
    }))
    .sort((a, b) => {
      if (b.weight !== a.weight) return b.weight - a.weight;
      return (a.userName || "").localeCompare(b.userName || "");
    });
};

export default ListarDistribuicaoService;
