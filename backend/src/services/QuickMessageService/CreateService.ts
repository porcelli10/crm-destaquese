import * as Yup from "yup";
import AppError from "../../errors/AppError";
import QuickMessage from "../../models/QuickMessage";
import categoriaDaResposta from "./categoriaDaResposta";

interface Data {
  shortcode: string;
  message: string;
  companyId: number | string;
  userId: number | string;
  categoryId?: unknown;
}

const CreateService = async (data: Data): Promise<QuickMessage> => {
  const { shortcode, message } = data;

  const ticketnoteSchema = Yup.object().shape({
    shortcode: Yup.string()
      .min(3, "ERR_QUICKMESSAGE_INVALID_NAME")
      .required("ERR_QUICKMESSAGE_REQUIRED"),
    message: Yup.string()
      .min(3, "ERR_QUICKMESSAGE_INVALID_NAME")
      .required("ERR_QUICKMESSAGE_REQUIRED")
  });

  try {
    await ticketnoteSchema.validate({ shortcode, message });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  const categoryId = await categoriaDaResposta(data.categoryId, data.companyId);

  const record = await QuickMessage.create({
    ...data,
    categoryId: categoryId ?? null
  } as any);

  return record;
};

export default CreateService;
