import Setting from "../../models/Setting";
import {
  SERVICE_ORDER_TEMPLATE_KEY,
  ServiceOrderTemplateConfig,
  parseTemplateConfig,
  serializeTemplateConfig
} from "./serviceOrderTemplate";

export const ShowServiceOrderTemplateService = async (
  companyId: number
): Promise<ServiceOrderTemplateConfig> => {
  const setting = await Setting.findOne({
    where: { companyId, key: SERVICE_ORDER_TEMPLATE_KEY }
  });

  // Sem registro = desligado. Não gravamos nada aqui: só quando o admin salva.
  return parseTemplateConfig(setting?.value);
};

export const UpdateServiceOrderTemplateService = async (
  companyId: number,
  template: any
): Promise<ServiceOrderTemplateConfig> => {
  // Passa pelo parse antes de gravar: variável desconhecida é descartada e
  // "ligado sem nome" volta a desligado, então o que entra no banco é sempre
  // um JSON completo e coerente.
  const config = serializeTemplateConfig(template);
  const value = JSON.stringify(config);

  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: SERVICE_ORDER_TEMPLATE_KEY },
    defaults: { companyId, key: SERVICE_ORDER_TEMPLATE_KEY, value } as any
  });

  await setting.update({ value });

  return config;
};
