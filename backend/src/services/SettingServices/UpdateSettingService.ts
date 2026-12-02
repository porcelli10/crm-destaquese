import AppError from "../../errors/AppError";
import Setting from "../../models/Setting";
import { CHAVE_PRESENCA, CHAVE_PRESENCA_DESDE } from "../../helpers/presencaNoAgendamento";

interface Request {
  key: string;
  value: string;
  companyId: number;
}

const UpdateSettingService = async ({
  key,
  value,
  companyId
}: Request): Promise<Setting | undefined> => {
  const [setting, criadaAgora] = await Setting.findOrCreate({
    where: {
      key,
      companyId
    }, 
    defaults: {
      key,
      value,
      companyId
    }
  });

  if (setting != null && setting?.companyId !== companyId) {
    throw new AppError("Não é possível consultar registros de outra empresa");
  }

  if (!setting) {
    throw new AppError("ERR_NO_SETTING_FOUND", 404);
  }

  // Criada agora pelo findOrCreate, a linha já vem com o valor novo.
  const ligouPresenca =
    key === CHAVE_PRESENCA &&
    value === "enabled" &&
    (criadaAgora || setting.value !== "enabled");

  await setting.update({ value });

  /*
   * Presença no agendamento: ligar grava QUANDO ligou. É a janela que deixa o
   * passivo quieto — só se move o agendamento cujo prazo vence depois disto.
   */
  if (ligouPresenca) {
    const [desde, criada] = await Setting.findOrCreate({
      where: { key: CHAVE_PRESENCA_DESDE, companyId },
      defaults: { key: CHAVE_PRESENCA_DESDE, companyId, value: new Date().toISOString() } as any
    });
    if (!criada) await desde.update({ value: new Date().toISOString() });
  }

  return setting;
};

export default UpdateSettingService;
