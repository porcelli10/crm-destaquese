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
  /** Nome e cor da raia "Em aberto" deste funil; vazio/`null` volta ao padrão. */
  defaultLaneName?: string | null;
  defaultLaneColor?: string | null;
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
  closedTagId,
  defaultLaneName,
  defaultLaneColor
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

  /*
   * A raia "Em aberto". Vazio volta ao padrão da tela — é como se "desliga" o
   * nome próprio sem apagar o funil. O nome tem teto porque é o título de uma
   * coluna de 270px; a cor é conferida como hex, senão um "roxo" digitado
   * viraria borda invisível no cabeçalho, sem erro em lugar nenhum.
   */
  if (defaultLaneName !== undefined) {
    const nome = (defaultLaneName || "").trim();
    if (nome.length > 40) throw new AppError("O nome da raia é longo demais (máx. 40).", 400);
    dados.defaultLaneName = nome || null;
  }
  if (defaultLaneColor !== undefined) {
    const cor = (defaultLaneColor || "").trim();
    if (cor && !/^#[0-9a-fA-F]{6}$/.test(cor)) {
      throw new AppError("Cor inválida: use o formato #RRGGBB.", 400);
    }
    dados.defaultLaneColor = cor || null;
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
