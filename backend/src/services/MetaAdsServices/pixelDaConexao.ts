import Whatsapp from "../../models/Whatsapp";
import MetaConversionConfig from "../../models/MetaConversionConfig";
import { datasetDaWaba, modoDeEnvio } from "./metaConversionsApi";
import { logger } from "../../utils/logger";

/*
 * Qual pixel serve a qual NÚMERO.
 *
 * Na Meta cada WABA tem o próprio conjunto de dados, e um evento de conversa
 * mandado ao conjunto de outra WABA é recusado ("A conta do WhatsApp Business
 * não corresponde a este conjunto de dados"). Empresa com dois números
 * (Elite Games BH, 10/11/2026: o pixel do 45 recebendo os leads do 46) precisa
 * de um pixel por número, e o evento tem de ir ao pixel da WABA por onde o
 * lead chegou.
 *
 * O vínculo não é cadastrado: é perguntado à Meta (GET /{waba}/dataset, com o
 * token da própria conexão) e guardado em `Whatsapps.metaDatasetId`.
 */

/** O conjunto de dados da WABA desta conexão, do cache ou perguntado à Meta. */
export const datasetDaConexao = async (
  whatsapp: Whatsapp | null
): Promise<string | null> => {
  if (!whatsapp?.officialWabaId) return null;
  if (whatsapp.metaDatasetId) return String(whatsapp.metaDatasetId);
  const token = (whatsapp as any).officialAccessToken;
  if (!token) return null;
  const id = await datasetDaWaba(String(whatsapp.officialWabaId), token);
  if (id) {
    try {
      await whatsapp.update({ metaDatasetId: id } as any);
    } catch (err) {
      logger.warn(`[meta-capi] não guardei o dataset da conexão ${whatsapp.id}: ${err}`);
    }
  }
  return id;
};

/**
 * Dos pixels candidatos (já ordenados), os que servem a esta conexão:
 * - modo CRM serve a qualquer número (não depende da WABA);
 * - modo conversa só o pixel cujo dataset é o da WABA.
 * Sem saber o dataset da WABA, ou sem nenhum pixel dela, devolve a lista como
 * veio — o comportamento de antes, e a Meta diz o motivo se recusar.
 */
export const filtrarPixelsDaConexao = (
  configs: MetaConversionConfig[],
  datasetDaWabaId: string | null
): MetaConversionConfig[] => {
  if (!datasetDaWabaId) return configs;
  const servem = configs.filter(
    c =>
      modoDeEnvio(c.sendMode) === "crm" || String(c.datasetId) === datasetDaWabaId
  );
  return servem.length ? servem : configs;
};

/** O pixel para um envio automático (venda, agendamento) deste atendimento. */
export const pixelDaConexao = async (
  companyId: number,
  whatsapp: Whatsapp | null
): Promise<MetaConversionConfig | null> => {
  const configs = await MetaConversionConfig.findAll({
    where: { companyId, active: true },
    order: [["id", "ASC"]]
  });
  if (configs.length <= 1) return configs[0] || null;
  const dataset = await datasetDaConexao(whatsapp);
  const escolhidos = filtrarPixelsDaConexao(configs, dataset);
  // Entre os que servem, prefere o de conversa (o que a WABA confirma).
  return (
    escolhidos.find(c => dataset && String(c.datasetId) === dataset) ||
    escolhidos[0] ||
    null
  );
};
