import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import { pipelinePadrao } from "../PipelineServices/ResolverPipelineService";

interface Request {
  name: string;
  color: string;
  kanban: number;
  companyId: number;
  /** Em qual funil a COLUNA entra. Ignorado em etiqueta comum. */
  pipelineId?: number | null;
}

const CreateService = async ({
  name,
  color = "#A4CCCC",
  kanban = 0,
  companyId,
  pipelineId
}: Request): Promise<Tag> => {
  const schema = Yup.object().shape({
    name: Yup.string().required().min(3)
  });

  try {
    await schema.validate({ name });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  /*
   * Coluna de Kanban PRECISA de funil — sem ele ela não aparece em quadro
   * nenhum, e quem acabou de criá-la concluiria que a gravação falhou. Sem
   * escolha explícita entra no funil padrão, que é onde a pessoa estava
   * olhando quando clicou.
   *
   * Etiqueta comum de contato não pertence a quadro nenhum e fica com nulo.
   */
  const funil =
    Number(kanban) === 1
      ? pipelineId || (await pipelinePadrao(companyId))?.id || null
      : null;

  const [tag] = await Tag.findOrCreate({
    where: { name, color, companyId, kanban },
    defaults: { name, color, companyId, kanban, pipelineId: funil } as any
  });

  await tag.reload();

  return tag;
};

export default CreateService;
