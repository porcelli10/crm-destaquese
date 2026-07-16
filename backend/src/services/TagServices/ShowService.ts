import Tag from "../../models/Tag";
import AppError from "../../errors/AppError";

const TagService = async (
  id: string | number,
  companyId?: number
): Promise<Tag> => {
  const tag = await Tag.findByPk(id);

  if (!tag) {
    throw new AppError("ERR_NO_TAG_FOUND", 404);
  }

  if (companyId !== undefined && Number(tag.companyId) !== Number(companyId)) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return tag;
};

export default TagService;
