import MetaCredential from "../../models/MetaCredential";
import MetaAdAccount from "../../models/MetaAdAccount";
import Company from "../../models/Company";
import AppError from "../../errors/AppError";
import {
  inspecionarToken,
  trocarCodigoPorToken,
  diagnosticarConversao,
  MetaAccountInfo,
  DiagnosticoConversao
} from "./metaAdsApi";

/** Escopos guardados como texto viram lista de novo aqui. */
const listaDeEscopos = (credential: MetaCredential): string[] =>
  (credential.scopes || "")
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);

/**
 * O token NUNCA sai daqui para o mundo. Ele dá acesso à conta de anúncios de
 * terceiro; devolvê-lo numa listagem seria entregar a chave a qualquer um com
 * sessão de admin — inclusive por engano, num log do navegador.
 */
const semToken = (credential: MetaCredential) => ({
  id: credential.id,
  companyId: credential.companyId,
  label: credential.label,
  expiresAt: credential.expiresAt,
  metaUserId: credential.metaUserId
});

export interface ConectarResponse {
  credentialId: number;
  expiresAt: Date | null;
  accounts: MetaAccountInfo[];
  /** se este token consegue devolver as vendas à Meta, e o que falta */
  conversions: DiagnosticoConversao;
}

/**
 * Guarda o token e devolve as contas de anúncios que ele enxerga, para o
 * usuário escolher quais vincular e a qual empresa.
 *
 * Valida contra a Meta ANTES de gravar: token que não serve não entra no
 * banco.
 */
export const ConectarMetaCredentialService = async (
  companyId: number,
  accessToken: string,
  label?: string
): Promise<ConectarResponse> => {
  if (!accessToken || accessToken.trim().length < 20) {
    throw new AppError("Informe o token de acesso da Meta.", 400);
  }

  return guardarCredencial(companyId, accessToken.trim(), label);
};

/**
 * Mesma coisa, mas a partir do authorization code do Login do Facebook para
 * Empresas — o caminho em que o cliente autoriza no popup e nunca vê um token.
 *
 * Daqui para baixo o fluxo é idêntico ao do token colado: o que muda é só como
 * o token chegou até aqui.
 */
export const ConectarMetaPorCodigoService = async (
  companyId: number,
  code: string,
  label?: string
): Promise<ConectarResponse> => {
  if (!code) {
    throw new AppError("Autorização da Meta incompleta (sem code).", 400);
  }

  const accessToken = await trocarCodigoPorToken(code);

  return guardarCredencial(companyId, accessToken, label);
};

const guardarCredencial = async (
  companyId: number,
  accessToken: string,
  label?: string
): Promise<ConectarResponse> => {
  const info = await inspecionarToken(accessToken);

  if (!info.accounts.length) {
    throw new AppError(
      "O token é válido mas não enxerga nenhuma conta de anúncios. Confira se o usuário tem acesso à conta no Business Manager.",
      400
    );
  }

  const credential = await MetaCredential.create({
    companyId,
    label: label || null,
    accessToken: accessToken.trim(),
    expiresAt: info.expiresAt,
    metaUserId: info.metaUserId,
    scopes: info.scopes.join(",") || null
  } as any);

  return {
    credentialId: credential.id,
    expiresAt: info.expiresAt,
    accounts: info.accounts,
    conversions: diagnosticarConversao(info.scopes)
  };
};

/**
 * Relista as contas de um token já guardado — para quando o cliente ganha
 * acesso a uma conta nova sem precisar colar o token de novo.
 */
export const ListarContasDaCredencialService = async (
  credentialId: number,
  companyId: number
): Promise<MetaAccountInfo[]> => {
  const credential = await MetaCredential.findOne({
    where: { id: credentialId, companyId }
  });

  if (!credential) {
    throw new AppError("Credencial não encontrada.", 404);
  }

  const info = await inspecionarToken(credential.accessToken);

  // Aproveita para atualizar validade e permissões: o token pode ter sido
  // renovado na Meta — e é assim que uma permissão recém-aprovada aparece aqui
  // sem ninguém reconectar nada.
  await credential.update({
    expiresAt: info.expiresAt,
    scopes: info.scopes.join(",") || credential.scopes
  });

  return info.accounts;
};

/**
 * Vincula uma conta de anúncios a uma empresa do CRM.
 *
 * `targetCompanyId` pode ser diferente da empresa dona do token: é o caso da
 * Destaque-se rodando anúncios para um cliente. Só o super-admin pode apontar
 * para outra empresa — do contrário, um admin qualquer despejaria os números
 * dele no relatório de terceiros.
 */
export const VincularContaService = async (params: {
  credentialId: number;
  ownerCompanyId: number;
  targetCompanyId: number;
  adAccountId: string;
  name?: string;
  currency?: string;
  isSuper: boolean;
}): Promise<MetaAdAccount> => {
  const {
    credentialId,
    ownerCompanyId,
    targetCompanyId,
    adAccountId,
    name,
    currency,
    isSuper
  } = params;

  const credential = await MetaCredential.findOne({
    where: { id: credentialId, companyId: ownerCompanyId }
  });

  if (!credential) {
    throw new AppError("Credencial não encontrada.", 404);
  }

  if (targetCompanyId !== ownerCompanyId && !isSuper) {
    throw new AppError(
      "Só o super-admin pode vincular uma conta de anúncios a outra empresa.",
      403
    );
  }

  const alvo = await Company.findByPk(targetCompanyId);
  if (!alvo) {
    throw new AppError("Empresa de destino não encontrada.", 404);
  }

  const [conta, criada] = await MetaAdAccount.findOrCreate({
    where: { companyId: targetCompanyId, adAccountId },
    defaults: {
      companyId: targetCompanyId,
      credentialId,
      adAccountId,
      name: name || null,
      currency: currency || null,
      active: true
    } as any
  });

  // Já existia apontando para um token antigo: passa a usar o novo. É o
  // caminho normal de renovação — sem isto, o cliente vincularia de novo e
  // esbarraria no índice único sem entender por quê.
  if (!criada) {
    await conta.update({
      credentialId,
      name: name || conta.name,
      currency: currency || conta.currency,
      active: true
    });
  }

  return conta;
};

export const ListarContasVinculadasService = async (
  companyId: number,
  isSuper: boolean
): Promise<any[]> => {
  const contas = await MetaAdAccount.findAll({
    where: isSuper ? {} : { companyId },
    include: [
      { model: MetaCredential, as: "credential" },
      { model: Company, as: "company", attributes: ["id", "name"] }
    ],
    order: [["id", "ASC"]]
  });

  return contas.map(conta => ({
    id: conta.id,
    companyId: conta.companyId,
    companyName: (conta as any).company?.name || null,
    adAccountId: conta.adAccountId,
    name: conta.name,
    currency: conta.currency,
    active: conta.active,
    credential: conta.credential ? semToken(conta.credential) : null,
    // Por conta, porque cada cliente autoriza a sua: uma pode estar apta a
    // enviar conversão e a outra não.
    conversions: conta.credential
      ? diagnosticarConversao(listaDeEscopos(conta.credential))
      : { ready: false, missing: [], known: false }
  }));
};

export const DesvincularContaService = async (
  id: number,
  companyId: number,
  isSuper: boolean
): Promise<void> => {
  const conta = await MetaAdAccount.findOne({
    where: isSuper ? { id } : { id, companyId }
  });

  if (!conta) {
    throw new AppError("Conta de anúncios não encontrada.", 404);
  }

  await conta.destroy();
};
