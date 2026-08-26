import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import ShowService from "./ShowService";

interface TagData {
  id?: number;
  name?: string;
  color?: string;
  kanban?: number;
  /** Mover a coluna para outro funil. */
  pipelineId?: number | null;
}

interface Request {
  tagData: TagData;
  id: string | number;
  companyId?: number;
}

const UpdateUserService = async ({
  tagData,
  id,
  companyId
}: Request): Promise<Tag | undefined> => {
  const tag = await ShowService(id, companyId);

  const schema = Yup.object().shape({
    name: Yup.string().min(3)
  });

  const { name, color, kanban, pipelineId } = tagData;

  try {
    await schema.validate({ name });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  await tag.update({
    name,
    color,
    kanban,
    // `undefined` não mexe no funil da coluna — é o que faz a tela antiga de
    // etiquetas, que não conhece funil, continuar salvando sem desmontar o
    // quadro de quem já tinha um.
    ...(pipelineId === undefined ? {} : { pipelineId })
  } as any);

  await tag.reload();
  return tag;
};

export default UpdateUserService;
