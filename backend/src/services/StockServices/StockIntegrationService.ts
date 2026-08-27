import crypto from "crypto";

import AppError from "../../errors/AppError";
import { cifrar } from "../../helpers/segredoDeIntegracao";
import StockIntegration from "../../models/StockIntegration";
import { normalizarBaseUrl } from "./minhaLojaConectadaApi";

/*
 * Guarda e devolve as credenciais das integrações de estoque.
 *
 * ## Duas origens, duas direções, duas regras de exposição
 *
 * | Origem | Quem chama quem | A credencial |
 * |---|---|---|
 * | `minhalojaconectada` | o CRM chama o ERP | é DELES, e **nunca** sai por API |
 * | `pedrinho` | o PEDRINHO chama o CRM | é NOSSA, e **tem de** ser mostrada |
 *
 * No Minha Loja Conectada a tela recebe `hasToken`, e salvar sem preencher o
 * campo MANTÉM o que está guardado — quem só quer trocar a URL ou desligar a
 * atualização de preço não deveria precisar colar o token de novo (e, tendo de
 * recolá-lo, acabaria guardando-o em algum bloco de notas). Mesma regra do
 * `MetaConversionConfig`.
 *
 * No PEDRINHO a régua inverte porque a credencial inverte: ela é emitida aqui
 * e só serve depois de copiada para dentro do outro sistema. Esconder o
 * próprio token que acabamos de gerar tornaria a integração impossível de
 * configurar. Ele mora em `inboundToken`, coluna separada do `token`, para que
 * nenhuma leitura futura possa publicar um pelo outro por engano — ver a
 * migration `20260827200000`.
 *
 * ## Uma linha por (empresa, origem)
 *
 * Antes era uma por empresa. As duas convivem: a loja pode receber do PEDRINHO
 * e ainda consultar o Minha Loja Conectada para o saldo das outras unidades. O
 * que continua proibido é DUAS do mesmo sistema — aí a última rodada mandaria,
 * e a divergência apareceria como "o saldo muda sozinho".
 */

export const PROVIDER_MLC = "minhalojaconectada";
export const PROVIDER_PEDRINHO = "pedrinho";
export const PROVIDER_NEX = "nex";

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

/** O que a tela do PEDRINHO precisa: o token à vista, e nenhuma URL. */
export interface IntegracaoDeEnvioParaTela {
  provider: string;
  /** O token de entrada, POR EXTENSO. Ver o cabeçalho. */
  inboundToken: string | null;
  active: boolean;
  updatePrices: boolean;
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
    createMissing: registro.createMissing,
    lastSyncAt: registro.lastSyncAt || null,
    lastError: registro.lastError || null,
    lastResult: ultimoResumo(registro)
  };
};

const paraTelaDeEnvio = (
  registro: StockIntegration | null
): IntegracaoDeEnvioParaTela => {
  if (!registro) {
    return {
      provider: PROVIDER_PEDRINHO,
      inboundToken: null,
      active: false,
      /*
       * Preço DESLIGADO por padrão só nesta origem, ao contrário das outras
       * duas. O Nextar exporta "R$ 0,00" no produto que ninguém precificou, e
       * zero não é ausência: ele atravessa o `paraNumero` como número legítimo
       * e sobrescreveria o preço digitado aqui. Quem quiser que o Nextar mande
       * no preço liga a chave sabendo o que está fazendo.
       */
      updatePrices: false,
      createMissing: true,
      lastSyncAt: null,
      lastError: null,
      lastResult: null
    };
  }

  return {
    provider: registro.provider,
    inboundToken: registro.inboundToken || null,
    active: registro.active,
    updatePrices: registro.updatePrices,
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
    provider: PROVIDER_MLC,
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

/* -------------------------------------------------------------------------
 * PEDRINHO — a origem que EMPURRA
 * ---------------------------------------------------------------------- */

/**
 * Um token de entrada novo.
 *
 * O prefixo `pdr_` não é enfeite: token solto num log, num print de tela ou num
 * arquivo de configuração fica identificável de imediato, e quem o encontrar
 * sabe onde revogá-lo. Mesma ideia dos prefixos que GitHub e Stripe usam.
 *
 * 32 bytes de `randomBytes`, e não `Math.random()`: o segundo é previsível, e
 * com ele "adivinhar o token" viraria "escrever o saldo do estoque de outra
 * empresa".
 */
export const gerarTokenDeEntrada = (): string =>
  `pdr_${crypto.randomBytes(32).toString("hex")}`;

export const mostrarPedrinho = async (
  companyId: number
): Promise<IntegracaoDeEnvioParaTela> =>
  paraTelaDeEnvio(await buscarIntegracao(companyId, PROVIDER_PEDRINHO));

interface SalvarPedrinhoRequest {
  companyId: number;
  active?: boolean;
  updatePrices?: boolean;
  createMissing?: boolean;
  /** Emite um token NOVO e invalida o anterior na mesma gravação. */
  rotacionarToken?: boolean;
}

export const salvarPedrinho = async ({
  companyId,
  active,
  updatePrices,
  createMissing,
  rotacionarToken = false
}: SalvarPedrinhoRequest): Promise<IntegracaoDeEnvioParaTela> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_PEDRINHO);

  const payload: any = {
    companyId,
    provider: PROVIDER_PEDRINHO,
    /*
     * `baseUrl` fica nulo: nesta direção o endereço é o NOSSO, e quem o guarda
     * é o outro lado. Uma string vazia por enfeite mentiria sobre o que a
     * linha significa — ver a migration.
     */
    baseUrl: null
  };

  if (active !== undefined) payload.active = Boolean(active);
  if (updatePrices !== undefined) payload.updatePrices = Boolean(updatePrices);
  if (createMissing !== undefined) {
    payload.createMissing = Boolean(createMissing);
  }

  /*
   * O token nasce junto com a linha. Uma integração criada sem token existiria
   * "ligada" e recusaria todo envio com 401, e o sintoma — "configurei e não
   * funciona" — não apontaria para lugar nenhum.
   */
  if (!atual || rotacionarToken) {
    payload.inboundToken = gerarTokenDeEntrada();
  }

  if (atual) {
    await atual.update(payload);
    return paraTelaDeEnvio(await atual.reload());
  }

  if (payload.active === undefined) payload.active = true;
  if (payload.updatePrices === undefined) payload.updatePrices = false;

  const criado = await StockIntegration.create(payload);
  return paraTelaDeEnvio(criado);
};

export const removerPedrinho = async (companyId: number): Promise<void> => {
  const atual = await buscarIntegracao(companyId, PROVIDER_PEDRINHO);
  if (atual) await atual.destroy();
};

/**
 * De quem é este token de entrada.
 *
 * Uma consulta só devolve empresa E configuração — é o que permite ao envio
 * chegar sem dizer de qual empresa é, do mesmo jeito que o `tokenAuth` resolve
 * a conexão pelo token do WhatsApp. Mandar o `companyId` no corpo seria pior:
 * um número trocado gravaria o catálogo de uma loja em cima do de outra.
 *
 * Token vazio devolve `null` ANTES de ir ao banco: um `WHERE` com string vazia
 * casaria com qualquer linha cuja coluna estivesse em branco. É a mesma
 * armadilha já documentada no `tokenAuth`.
 */
export const buscarPorTokenDeEntrada = async (
  token: string
): Promise<StockIntegration | null> => {
  const limpo = (token || "").trim();
  if (!limpo) return null;

  return StockIntegration.findOne({
    where: { inboundToken: limpo, provider: PROVIDER_PEDRINHO }
  });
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
       * Preço DESLIGADO por padrão, como no PEDRINHO: o Nex também carrega
       * produto sem preço, e ligar isso sem querer zeraria o que foi
       * precificado no CRM. Quem quer o Nex mandando no preço liga a chave.
       */
      updatePrices: false,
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
  createMissing?: boolean;
}

export const salvarNex = async ({
  companyId,
  email,
  senha,
  active,
  updatePrices,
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

export { paraTela, paraTelaDeEnvio, paraTelaNex };
