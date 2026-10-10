import axios from "axios";
import AppError from "../../errors/AppError";
import MetaConversionConfig from "../../models/MetaConversionConfig";
import { explicarErro } from "./metaConversionsApi";

const GRAPH_BASE = "https://graph.facebook.com";
const version = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

/**
 * O token NUNCA sai daqui. Quem o tiver grava eventos falsos no dataset de
 * anúncios da empresa — e evento falso não se apaga: ele já entrou na
 * otimização da campanha.
 */
const semToken = (config: MetaConversionConfig | null) => {
  if (!config) return null;

  return {
    id: config.id,
    datasetId: config.datasetId,
    active: config.active,
    hasToken: Boolean(config.accessToken),
    lastEventAt: config.lastEventAt,
    lastError: config.lastError,
    defaultValue: config.defaultValue != null ? Number(config.defaultValue) : null
  };
};

export const MostrarConversionConfigService = async (companyId: number) => {
  const config = await MetaConversionConfig.findOne({ where: { companyId } });

  return semToken(config);
};

/**
 * Confere se o par dataset + token realmente escreve, SEM gravar evento.
 *
 * O truque é mandar `data: []`. A Meta valida a credencial antes do corpo:
 * quem não pode escrever leva erro de permissão (#200/#10/#190) e quem pode
 * leva "param data must be non-empty" — que é a resposta que queremos ver.
 * Assim o admin descobre no cadastro, e não no primeiro negócio fechado.
 */
export const TestarConversionConfigService = async (
  datasetId: string,
  accessToken: string
): Promise<{ ok: boolean; message: string }> => {
  if (!datasetId || !accessToken) {
    throw new AppError("Informe o dataset e o token.", 400);
  }

  try {
    await axios.post(
      `${GRAPH_BASE}/${version()}/${String(datasetId).trim()}/events`,
      { data: [] },
      { params: { access_token: accessToken.trim() }, timeout: 30000 }
    );

    // Não deve acontecer (corpo vazio), mas aceitar é aceitar.
    return { ok: true, message: "Dataset e token aceitos pela Meta." };
  } catch (err: any) {
    const meta = err?.response?.data?.error;
    const msg = String(meta?.message || "");

    if (msg.includes("data must be non-empty")) {
      return {
        ok: true,
        message: "Dataset e token válidos: a Meta aceita eventos deste token."
      };
    }

    return { ok: false, message: explicarErro(err) };
  }
};

export const SalvarConversionConfigService = async (params: {
  companyId: number;
  datasetId: string;
  accessToken?: string;
  active?: boolean;
  defaultValue?: number | string | null;
}) => {
  const { companyId, datasetId, accessToken, active } = params;
  // Valor médio da venda (10/10/2026): vazio/0 = não usar.
  const valorMedio =
    params.defaultValue === undefined
      ? undefined
      : Number(String(params.defaultValue ?? "").replace(",", ".")) > 0
        ? Number(String(params.defaultValue).replace(",", "."))
        : null;

  if (!datasetId || !String(datasetId).trim()) {
    throw new AppError("Informe o id do dataset (pixel).", 400);
  }

  const existente = await MetaConversionConfig.findOne({ where: { companyId } });

  // Sem token novo, mantém o guardado: a tela nunca recebe o token de volta,
  // então exigi-lo em toda edição obrigaria a recolar o token só para trocar
  // o dataset ou desligar o envio.
  const token = accessToken?.trim() || existente?.accessToken;

  if (!token) {
    throw new AppError("Informe o token de acesso do dataset.", 400);
  }

  const teste = await TestarConversionConfigService(String(datasetId), token);
  if (!teste.ok) {
    throw new AppError(`A Meta recusou: ${teste.message}`, 400);
  }

  if (existente) {
    await existente.update({
      datasetId: String(datasetId).trim(),
      accessToken: token,
      active: active !== undefined ? active : existente.active,
      ...(valorMedio !== undefined ? { defaultValue: valorMedio } : {}),
      lastError: null
    });
    return semToken(existente);
  }

  const criado = await MetaConversionConfig.create({
    companyId,
    datasetId: String(datasetId).trim(),
    accessToken: token,
    active: active !== undefined ? active : true,
    defaultValue: valorMedio ?? null
  } as any);

  return semToken(criado);
};

export const RemoverConversionConfigService = async (
  companyId: number
): Promise<void> => {
  const config = await MetaConversionConfig.findOne({ where: { companyId } });
  if (!config) {
    throw new AppError("Nenhum destino de conversão configurado.", 404);
  }

  await config.destroy();
};
