import AppError from "../../errors/AppError";
import { cifrar } from "../../helpers/segredoDeIntegracao";
import StockIntegration from "../../models/StockIntegration";
import { normalizarBaseUrl } from "./minhaLojaConectadaApi";

/*
 * Guarda e devolve as credenciais das integrações de estoque.
 *
 * ## Duas origens, e as duas credenciais são DELES
 *
 * | Origem | Quem chama quem | A credencial |
 * |---|---|---|
 * | `minhalojaconectada` | o CRM chama o ERP | token do fornecedor |
 * | `nex` | o CRM entra no Nex pela loja | e-mail e senha do lojista |
 * | `smartpos` | o CRM chama a API da SmartPOS | chave (Identificador + Segredo) |
 *
 * Nas duas a tela recebe só `hasToken` / `hasNexPassword`, e salvar sem
 * preencher o campo MANTÉM o que está guardado — quem só quer trocar a URL ou
 * desligar a atualização de preço não deveria precisar colar a credencial de
 * novo (e, tendo de colá-la, acabaria guardando-a em algum bloco de notas).
 * Mesma regra do `MetaConversionConfig`.
 *
 * Houve uma terceira, o PEDRINHO, em que a direção invertia: o Nextar da loja
 * EMPURRAVA o catálogo para cá e a credencial era NOSSA, emitida aqui e
 * mostrada na tela (`inboundToken`). Ela saiu em 2026-08-28 — o Nex puxa o
 * mesmo estoque sem instalar nada na máquina da loja. A coluna `inboundToken`
 * continua no banco, sem leitor: apagá-la exigiria desfazer a migration
 * `20260827200000`, cujo `down` devolve o índice único só em `companyId` e
 * impediria a empresa de ter Minha Loja Conectada e Nex ao mesmo tempo.
 *
 * ## Uma linha por (empresa, origem)
 *
 * Antes era uma por empresa. As duas convivem: a loja pode puxar do Nex e
 * ainda consultar o Minha Loja Conectada para o saldo das outras unidades. O
 * que continua proibido é DUAS do mesmo sistema — aí a última rodada mandaria,
 * e a divergência apareceria como "o saldo muda sozinho".
 */

export const PROVIDER_MLC = "minhalojaconectada";
export const PROVIDER_NEX = "nex";
export const PROVIDER_SMARTPOS = "smartpos";
/** Catálogo do GestãoClick (2026-11-03): credenciais em `GestaoClickIntegrations`, a linha daqui é o interruptor. */
export const PROVIDER_GESTAOCLICK = "gestaoclick";
/** Tabela de preços (e de prazos) de serviço do Portal VIRABC — ver `virabcApi.ts`. */
export const PROVIDER_VIRABC = "virabc";

export interface IntegracaoParaTela {
  provider: string;
  baseUrl: string;
  hasToken: boolean;
  active: boolean;
  updatePrices: boolean;
  /** A origem manda no NOME e na CATEGORIA. Ver `SincronizarEstoqueService`. */
  updateNames: boolean;
  createMissing: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  lastResult: any | null;
}

const ultimoResumo = (registro: StockIntegration): any => {
  try {
    return registro.lastResult ? JSON.parse(registro.lastResult) : null;
  } catch {
    // Resumo ilegível é detalhe de tela, não motivo para a rota falhar.
    return null;
  }
};

const paraTela = (registro: StockIntegration | null): IntegracaoParaTela => {
  if (!registro) {
    return {
      provider: PROVIDER_MLC,
      baseUrl: "",
      hasToken: false,
      active: false,
      updatePrices: true,
      updateNames: false,
      createMissing: true,
      lastSyncAt: null,
      lastError: null,
      lastResult: null
    };
  }

  return {
    provider: registro.provider,
    baseUrl: registro.baseUrl,
    hasToken: Boolean(registro.token),
    active: registro.active,
    updatePrices: registro.updatePrices,
    updateNames: Boolean(registro.updateNames),
    createMissing: registro.createMissing,
    lastSyncAt: registro.lastSyncAt || null,
    lastError: registro.lastError || null,
    lastResult: ultimoResumo(registro)
  };
};

export const buscarIntegracao = async (
  companyId: number,
  provider: string = PROVIDER_MLC
): Promise<StockIntegration | null> =>
  StockIntegration.findOne({ where: { companyId, provider } });

export const mostrarIntegracao = async (
  companyId: number
): Promise<IntegracaoParaTela> => paraTela(await buscarIntegracao(companyId));

interface SalvarRequest {
  companyId: number;
  baseUrl?: string;
  token?: string;
  active?: boolean;
  updatePrices?: boolean;
  updateNames?: boolean;
  createMissing?: boolean;
}

export const salvarIntegracao = async ({
  companyId,
  baseUrl,
  token,
  active,
  updatePrices,
  updateNames,
  createMissing
}: SalvarRequest): Promise<IntegracaoParaTela> => {
  const atual = await buscarIntegracao(companyId);

  const url = baseUrl === undefined ? atual?.baseUrl : normalizarBaseUrl(baseUrl);

  if (!url) {
    throw new AppError("Informe o endereço do sistema.");
  }

  const payload: any = {
    companyId,
    provider: PROVIDER_MLC,
    baseUrl: url
  };

  // Campo em branco = não mexe. Ver o cabeçalho.
  if (token) payload.token = token;
  if (active !== undefined) payload.active = Boolean(active);
  if (updatePrices !== undefined) payload.updatePrices = Boolean(updatePrices);
  if (updateNames !== undefined) payload.updateNames = Boolean(updateNames);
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

/* -------------------------------------------------------------------------
 * NEX — o CRM PUXA logando pela loja
 * ---------------------------------------------------------------------- */

/** O que a tela do Nex mostra. A senha nunca sai — só se ela existe. */
export interface IntegracaoNexParaTela {
  provider: string;
  nexEmail: string;
  hasNexPassword: boolean;
  active: boolean;
  updatePrices: boolean;
  /** A origem manda no NOME e na CATEGORIA. Ver `SincronizarEstoqueService`. */
  updateNames: boolean;
  createMissing: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  lastResult: any | null;
}

const paraTelaNex = (
  registro: StockIntegration | null
): IntegracaoNexParaTela => {
  if (!registro) {
    return {
      provider: PROVIDER_NEX,
      nexEmail: "",
      hasNexPassword: false,
      active: false,
      /*
       * Preço DESLIGADO por padrão, ao contrário do Minha Loja Conectada: o Nex
       * carrega produto sem preço, e ligar isso sem querer zeraria o que foi
       * precificado no CRM. Quem quer o Nex mandando no preço liga a chave.
       */
      updatePrices: false,
      updateNames: false,
      createMissing: true,
      lastSyncAt: null,
      lastError: null,
      lastResult: null
    };
  }

  return {
    provider: registro.provider,
    nexEmail: registro.nexEmail || "",
    hasNexPassword: Boolean(registro.nexPassword),
    active: registro.active,
    updatePrices: registro.updatePrices,
    updateNames: Boolean(registro.updateNames),
    createMissing: registro.createMissing,
    lastSyncAt: registro.lastSyncAt || null,
    lastError: registro.lastError || null,
    lastResult: ultimoResumo(registro)
  };
};

export const mostrarNex = async (
  companyId: number
): Promise<IntegracaoNexParaTela> =>
  paraTelaNex(await buscarIntegracao(companyId, PROVIDER_NEX));

interface SalvarNexRequest {
  companyId: number;
  email?: string;
  senha?: string;
  active?: boolean;
  updatePrices?: boolean;
  updateNames?: boolean;
  createMissing?: boolean;
}

export const salvarNex = async ({
  companyId,
  email,
  senha,
  active,
  updatePrices,
  updateNames,
  createMissing
}: SalvarNexRequest): Promise<IntegracaoNexParaTela> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_NEX);

  const emailFinal = email === undefined ? atual?.nexEmail : email.trim();
  if (!emailFinal) {
    throw new AppError("Informe o e-mail de login do Nex.");
  }

  const payload: any = {
    companyId,
    provider: PROVIDER_NEX,
    baseUrl: null,
    nexEmail: emailFinal
  };

  /*
   * Senha em branco = mantém a guardada. Mesma regra do token do Minha Loja
   * Conectada: quem só troca o e-mail ou uma chave não deveria ter de colar a
   * senha de novo — e, tendo de colá-la, acabaria guardando-a num bloco de
   * notas. A senha entra CIFRADA; ver `segredoDeIntegracao`.
   */
  if (senha) payload.nexPassword = cifrar(senha);
  if (active !== undefined) payload.active = Boolean(active);
  if (updatePrices !== undefined) payload.updatePrices = Boolean(updatePrices);
  if (updateNames !== undefined) payload.updateNames = Boolean(updateNames);
  if (createMissing !== undefined) payload.createMissing = Boolean(createMissing);

  if (atual) {
    await atual.update(payload);
    return paraTelaNex(await atual.reload());
  }

  // Ao criar, exige a senha: uma integração ligada sem senha recusaria toda
  // sincronização, e o sintoma não apontaria para lugar nenhum.
  if (!payload.nexPassword) {
    throw new AppError("Informe a senha do Nex.");
  }
  if (payload.active === undefined) payload.active = true;
  if (payload.updatePrices === undefined) payload.updatePrices = false;

  const criado = await StockIntegration.create(payload);
  return paraTelaNex(criado);
};

export const removerNex = async (companyId: number): Promise<void> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_NEX);
  if (atual) await atual.destroy();
};

/* -------------------------------------------------------------------------
 * SMARTPOS — o CRM PUXA por API, com chave de duas metades
 * ---------------------------------------------------------------------- */

/** O que a tela da SmartPOS mostra. O segredo nunca sai — só se ele existe. */
export interface IntegracaoSmartposParaTela {
  provider: string;
  apiKeyId: string;
  hasApiKeySecret: boolean;
  active: boolean;
  updatePrices: boolean;
  updateNames: boolean;
  createMissing: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  lastResult: any | null;
}

const paraTelaSmartpos = (
  registro: StockIntegration | null
): IntegracaoSmartposParaTela => {
  if (!registro) {
    return {
      provider: PROVIDER_SMARTPOS,
      apiKeyId: "",
      hasApiKeySecret: false,
      active: false,
      // A SmartPOS traz preço de venda e custo em todo produto (é PDV), então
      // o preço nasce ligado, como no Minha Loja Conectada.
      updatePrices: true,
      updateNames: false,
      createMissing: true,
      lastSyncAt: null,
      lastError: null,
      lastResult: null
    };
  }

  return {
    provider: registro.provider,
    apiKeyId: registro.apiKeyId || "",
    hasApiKeySecret: Boolean(registro.apiKeySecret),
    active: registro.active,
    updatePrices: registro.updatePrices,
    updateNames: Boolean(registro.updateNames),
    createMissing: registro.createMissing,
    lastSyncAt: registro.lastSyncAt || null,
    lastError: registro.lastError || null,
    lastResult: ultimoResumo(registro)
  };
};

export const mostrarSmartpos = async (
  companyId: number
): Promise<IntegracaoSmartposParaTela> =>
  paraTelaSmartpos(await buscarIntegracao(companyId, PROVIDER_SMARTPOS));

interface SalvarSmartposRequest {
  companyId: number;
  keyId?: string;
  secret?: string;
  active?: boolean;
  updatePrices?: boolean;
  updateNames?: boolean;
  createMissing?: boolean;
}

export const salvarSmartpos = async ({
  companyId,
  keyId,
  secret,
  active,
  updatePrices,
  updateNames,
  createMissing
}: SalvarSmartposRequest): Promise<IntegracaoSmartposParaTela> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_SMARTPOS);

  const id = keyId === undefined ? atual?.apiKeyId : String(keyId).trim();
  if (!id) {
    throw new AppError("Informe o Identificador da chave da SmartPOS.");
  }

  const payload: any = {
    companyId,
    provider: PROVIDER_SMARTPOS,
    baseUrl: null,
    apiKeyId: id
  };

  // Segredo em branco = mantém o guardado; entra CIFRADO. Ver o Nex acima.
  if (secret) payload.apiKeySecret = cifrar(String(secret).trim());
  if (active !== undefined) payload.active = Boolean(active);
  if (updatePrices !== undefined) payload.updatePrices = Boolean(updatePrices);
  if (updateNames !== undefined) payload.updateNames = Boolean(updateNames);
  if (createMissing !== undefined) payload.createMissing = Boolean(createMissing);

  if (atual) {
    await atual.update(payload);
    return paraTelaSmartpos(await atual.reload());
  }

  if (!payload.apiKeySecret) {
    throw new AppError("Informe o Segredo da chave da SmartPOS.");
  }
  if (payload.active === undefined) payload.active = true;

  const criado = await StockIntegration.create(payload);
  return paraTelaSmartpos(criado);
};

export const removerSmartpos = async (companyId: number): Promise<void> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_SMARTPOS);
  if (atual) await atual.destroy();
};

/* -------------------------------------------------------------------------
 * VIRABC — o CRM PUXA a tabela de preços e a de prazos, um token cada
 * ---------------------------------------------------------------------- */

/** O que a tela da VIRABC mostra. Os tokens nunca saem — só se existem. */
export interface IntegracaoVirabcParaTela {
  provider: string;
  hasTokenPrecos: boolean;
  hasTokenPrazos: boolean;
  active: boolean;
  updatePrices: boolean;
  updateNames: boolean;
  createMissing: boolean;
  lastSyncAt: Date | null;
  lastError: string | null;
  lastResult: any | null;
}

const paraTelaVirabc = (registro: StockIntegration | null): IntegracaoVirabcParaTela => ({
  provider: PROVIDER_VIRABC,
  hasTokenPrecos: Boolean(registro?.token),
  hasTokenPrazos: Boolean(registro?.apiKeySecret),
  active: Boolean(registro?.active),
  // É a tabela de preços da loja: preço, nome e itens novos nascem ligados.
  updatePrices: registro ? registro.updatePrices : true,
  updateNames: registro ? Boolean(registro.updateNames) : true,
  createMissing: registro ? registro.createMissing : true,
  lastSyncAt: registro?.lastSyncAt || null,
  lastError: registro?.lastError || null,
  lastResult: registro ? ultimoResumo(registro) : null
});

export const mostrarVirabc = async (companyId: number): Promise<IntegracaoVirabcParaTela> =>
  paraTelaVirabc(await buscarIntegracao(companyId, PROVIDER_VIRABC));

export const salvarVirabc = async ({
  companyId,
  tokenPrecos,
  tokenPrazos,
  active,
  updatePrices,
  updateNames,
  createMissing
}: {
  companyId: number;
  tokenPrecos?: string;
  tokenPrazos?: string;
  active?: boolean;
  updatePrices?: boolean;
  updateNames?: boolean;
  createMissing?: boolean;
}): Promise<IntegracaoVirabcParaTela> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_VIRABC);
  const payload: any = {};
  // Token em branco = mantém o guardado; entra CIFRADO.
  const precos = String(tokenPrecos || "").trim();
  const prazos = String(tokenPrazos || "").trim();
  if (precos) payload.token = cifrar(precos);
  if (prazos) payload.apiKeySecret = cifrar(prazos);
  if (active !== undefined) payload.active = Boolean(active);
  if (updatePrices !== undefined) payload.updatePrices = Boolean(updatePrices);
  if (updateNames !== undefined) payload.updateNames = Boolean(updateNames);
  if (createMissing !== undefined) payload.createMissing = Boolean(createMissing);

  if (atual) {
    if (Object.keys(payload).length) await atual.update(payload);
    return paraTelaVirabc(await atual.reload());
  }

  if (!payload.token) {
    throw new AppError("Informe o token da tabela de preços da VIRABC.");
  }
  const criado = await StockIntegration.create({
    companyId,
    provider: PROVIDER_VIRABC,
    baseUrl: null,
    active: payload.active ?? true,
    updatePrices: payload.updatePrices ?? true,
    updateNames: payload.updateNames ?? true,
    createMissing: payload.createMissing ?? true,
    ...payload
  } as any);
  return paraTelaVirabc(criado);
};

export const removerVirabc = async (companyId: number): Promise<void> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_VIRABC);
  if (atual) await atual.destroy();
};

export { paraTela, paraTelaNex, paraTelaSmartpos, paraTelaVirabc };
