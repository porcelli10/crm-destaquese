import AppError from "../../errors/AppError";
import StockIntegration from "../../models/StockIntegration";
import { normalizarBaseUrl } from "./minhaLojaConectadaApi";

/*
 * Guarda e devolve a credencial da integração de estoque.
 *
 * O `token` NUNCA sai por aqui. A tela recebe `hasToken`, e salvar sem
 * preencher o campo MANTÉM o que está guardado — quem só quer trocar a URL
 * ou desligar a atualização de preço não deveria precisar colar o token de
 * novo (e, tendo de recolá-lo, acabaria guardando-o em algum bloco de notas).
 * Mesma regra do `MetaConversionConfig`.
 */

export interface IntegracaoParaTela {
  provider: string;
  baseUrl: string;
  hasToken: boolean;
  active: boolean;
  updatePrices: boolean;
  createMissing: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  lastResult: any | null;
}

const paraTela = (registro: StockIntegration | null): IntegracaoParaTela => {
  if (!registro) {
    return {
      provider: "minhalojaconectada",
      baseUrl: "",
      hasToken: false,
      active: false,
      updatePrices: true,
      createMissing: true,
      lastSyncAt: null,
      lastError: null,
      lastResult: null
    };
  }

  let ultimo: any = null;
  try {
    ultimo = registro.lastResult ? JSON.parse(registro.lastResult) : null;
  } catch {
    // Resumo ilegível é detalhe de tela, não motivo para a rota falhar.
    ultimo = null;
  }

  return {
    provider: registro.provider,
    baseUrl: registro.baseUrl,
    hasToken: Boolean(registro.token),
    active: registro.active,
    updatePrices: registro.updatePrices,
    createMissing: registro.createMissing,
    lastSyncAt: registro.lastSyncAt || null,
    lastError: registro.lastError || null,
    lastResult: ultimo
  };
};

export const buscarIntegracao = async (
  companyId: number
): Promise<StockIntegration | null> =>
  StockIntegration.findOne({ where: { companyId } });

export const mostrarIntegracao = async (
  companyId: number
): Promise<IntegracaoParaTela> => paraTela(await buscarIntegracao(companyId));

interface SalvarRequest {
  companyId: number;
  baseUrl?: string;
  token?: string;
  active?: boolean;
  updatePrices?: boolean;
  createMissing?: boolean;
}

export const salvarIntegracao = async ({
  companyId,
  baseUrl,
  token,
  active,
  updatePrices,
  createMissing
}: SalvarRequest): Promise<IntegracaoParaTela> => {
  const atual = await buscarIntegracao(companyId);

  const url = baseUrl === undefined ? atual?.baseUrl : normalizarBaseUrl(baseUrl);

  if (!url) {
    throw new AppError("Informe o endereço do sistema.");
  }

  const payload: any = {
    companyId,
    provider: "minhalojaconectada",
    baseUrl: url
  };

  // Campo em branco = não mexe. Ver o cabeçalho.
  if (token) payload.token = token;
  if (active !== undefined) payload.active = Boolean(active);
  if (updatePrices !== undefined) payload.updatePrices = Boolean(updatePrices);
  if (createMissing !== undefined) {
    payload.createMissing = Boolean(createMissing);
  }

  if (atual) {
    await atual.update(payload);
    return paraTela(await atual.reload());
  }

  const criado = await StockIntegration.create(payload);
  return paraTela(criado);
};

export const removerIntegracao = async (companyId: number): Promise<void> => {
  const atual = await buscarIntegracao(companyId);
  if (atual) await atual.destroy();
};

export { paraTela };
