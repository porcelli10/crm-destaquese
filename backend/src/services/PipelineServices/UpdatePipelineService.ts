import AppError from "../../errors/AppError";
import Pipeline from "../../models/Pipeline";
import Tag from "../../models/Tag";
import { mesmoNome } from "./CreatePipelineService";

interface Request {
  id: number;
  companyId: number;
  name?: string;
  position?: number;
  /** `null` desliga o fechamento automático por valor neste funil. */
  closedTagId?: number | null;
}

/**
 * Renomear, reordenar e escolher a coluna de fechamento.
 *
 * A coluna de fechamento é conferida contra ESTE funil, não contra a empresa:
 * apontar o "Fechado" do funil de vendas como fechamento da assistência faria
 * o card pular de quadro sozinho quando alguém lançasse um valor — e o dono do
 * card veria a conversa sumir da coluna que estava olhando.
 */
const UpdatePipelineService = async ({
  id,
  companyId,
  name,
  position,
  closedTagId
}: Request): Promise<Pipeline> => {
  const pipeline = await Pipeline.findOne({ where: { id, companyId } });
  if (!pipeline) throw new AppError("ERR_PIPELINE_NOT_FOUND", 404);

  const dados: any = {};

  if (name !== undefined) {
    const nome = (name || "").trim();
    if (!nome) throw new AppError("ERR_PIPELINE_NAME_REQUIRED");

    const outros = await Pipeline.findAll({ where: { companyId } });
    if (outros.some(p => p.id !== id && mesmoNome(p.name, nome))) {
      throw new AppError("ERR_PIPELINE_DUPLICATED");
    }
    dados.name = nome;
  }

  if (position !== undefined) {
    const n = Number(position);
    if (!Number.isInteger(n) || n < 0) {
      throw new AppError("ERR_PIPELINE_INVALID_POSITION");
    }
    dados.position = n;
  }

  if (closedTagId !== undefined) {
    if (closedTagId === null) {
      dados.closedTagId = null;
    } else {
      const coluna = await Tag.findOne({
        where: { id: closedTagId, companyId, kanban: 1, pipelineId: id }
      });
      if (!coluna) throw new AppError("ERR_PIPELINE_CLOSED_TAG_INVALID");
      dados.closedTagId = coluna.id;
    }
  }

  await pipeline.update(dados);
  return pipeline;
};

export default UpdatePipelineService;
