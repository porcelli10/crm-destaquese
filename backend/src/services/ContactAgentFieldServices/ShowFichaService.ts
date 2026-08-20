import ContactAgentField from "../../models/ContactAgentField";
import User from "../../models/User";
import ListaDeCamposService from "./ListaDeCamposService";
import { montarFicha, LinhaDaFicha } from "./fichaDoAgente";

export interface LinhaDaFichaNaTela extends LinhaDaFicha {
  pinnedByName?: string | null;
  pinnedAt?: Date | null;
}

/**
 * A ficha de um contato, na ordem da lista da empresa e já com os campos
 * vazios — é essa a forma que a gaveta desenha.
 *
 * Rota própria, e não um campo a mais no `ShowTicketService`: o contato lá vem
 * com `attributes` restrito a cinco colunas de propósito, e a lista de
 * atendimentos é paginada. Texto de ficha não tem por que viajar em toda
 * listagem — a mesma régua que manteve o corpo do anúncio fora do payload do
 * Kanban.
 */
const ShowFichaService = async (
  contactId: number,
  companyId: number
): Promise<{ campos: LinhaDaFichaNaTela[]; lista: string[] }> => {
  const lista = await ListaDeCamposService(companyId);

  const gravados = await ContactAgentField.findAll({
    where: { contactId, companyId },
    include: [{ model: User, as: "pinnedBy", attributes: ["id", "name"] }],
    order: [["id", "ASC"]]
  });

  const porNome = new Map(gravados.map(g => [g.name, g]));

  const campos = montarFicha(
    lista,
    gravados.map(g => ({ name: g.name, value: g.value, pinned: g.pinned }))
  ).map(linha => {
    const gravado = porNome.get(linha.name);
    return {
      ...linha,
      pinnedByName: gravado?.pinnedBy?.name || null,
      pinnedAt: gravado?.pinnedAt || null
    };
  });

  return { campos, lista };
};

export default ShowFichaService;
