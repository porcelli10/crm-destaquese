import Setting from "../../models/Setting";
import {
  SERVICE_ORDER_NOTIFICATIONS_KEY,
  ServiceOrderNotificationConfig,
  parseNotificationConfig,
  serializeNotificationConfig
} from "./serviceOrderNotifications";

export const ShowServiceOrderNotificationsService = async (
  companyId: number
): Promise<ServiceOrderNotificationConfig> => {
  const setting = await Setting.findOne({
    where: { companyId, key: SERVICE_ORDER_NOTIFICATIONS_KEY }
  });

  // Sem registro = padrões de fábrica. Não gravamos nada aqui: só quando o
  // usuário salva de fato.
  return parseNotificationConfig(setting?.value);
};

export const UpdateServiceOrderNotificationsService = async (
  companyId: number,
  notifications: any
): Promise<ServiceOrderNotificationConfig> => {
  // Passa pelo parse antes de gravar: status desconhecido é descartado e
  // campo faltando volta ao padrão, então o que entra no banco é sempre um
  // JSON completo e válido.
  const config = serializeNotificationConfig(notifications);
  const value = JSON.stringify(config);

  const [setting] = await Setting.findOrCreate({
    where: { companyId, key: SERVICE_ORDER_NOTIFICATIONS_KEY },
    defaults: { companyId, key: SERVICE_ORDER_NOTIFICATIONS_KEY, value } as any
  });

  await setting.update({ value });

  return config;
};
