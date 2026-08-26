import Tag from "../../models/Tag";
import { pipelinePadrao } from "../PipelineServices/ResolverPipelineService";

interface Request {
  companyId: number;
  /** Qual funil. Ausente = o padrão da empresa. */
  pipelineId?: number | null;
}

/**
 * As colunas de UM funil, na ordem do quadro.
 *
 * Sem `pipelineId` cai no padrão da empresa — é o que mantém a chamada antiga
 * (`GET /tags/kanban`, sem parâmetro) devolvendo exatamente o quadro que ela
 * devolvia antes de existirem funis.
 *
 * Coluna com `pipelineId` nulo NÃO aparece em quadro nenhum: ela só existe se
 * alguém apagou o funil dela, e mostrá-la no padrão colocaria etapa de um
 * funil dentro de outro sem ninguém ter movido nada.
 */
const KanbanListService = async ({
  companyId,
  pipelineId
}: Request): Promise<Tag[]> => {
  const alvo = pipelineId || (await pipelinePadrao(companyId))?.id || null;

  // Empresa sem funil nenhum: quadro vazio, e não "todas as colunas". Devolver
  // tudo aqui faria as colunas órfãs reaparecerem justamente onde não deviam.
  if (!alvo) return [];

  const tags = await Tag.findAll({
    where: {
      kanban: 1,
      companyId,
      pipelineId: alvo
    },
    order: [
      ["position", "ASC"],
      ["id", "ASC"]
    ],
    raw: true
  });
  return tags;
};

export default KanbanListService;
