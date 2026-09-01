import AppError from "../../errors/AppError";
import MaposIntegration from "../../models/MaposIntegration";
import { chamarJson, esquecerSessao, normalizarBaseUrl } from "./maposClient";
import { logger } from "../../utils/logger";

export interface IntegracaoParaTela {
  baseUrl: string;
  email: string;
  hasPassword: boolean;
  active: boolean;
  lastError: string | null;
  lastCheckedAt: Date | null;
}

/** A senha NUNCA sai por API — a tela recebe so `hasPassword`. */
const paraTela = (r: MaposIntegration | null): IntegracaoParaTela | null =>
  r
    ? {
        baseUrl: r.baseUrl,
        email: r.email,
        hasPassword: Boolean(r.password),
        active: r.active,
        lastError: r.lastError || null,
        lastCheckedAt: r.lastCheckedAt || null
      }
    : null;

export const mostrar = async (
  companyId: number
): Promise<IntegracaoParaTela | null> =>
  paraTela(await MaposIntegration.findOne({ where: { companyId } }));

export const salvar = async ({
  companyId,
  baseUrl,
  email,
  password,
  active
}: {
  companyId: number;
  baseUrl?: string;
  email?: string;
  password?: string;
  active?: boolean;
}): Promise<IntegracaoParaTela> => {
  const existente = await MaposIntegration.findOne({ where: { companyId } });

  const endereco = normalizarBaseUrl(baseUrl ?? existente?.baseUrl ?? "");
  const usuario = (email ?? existente?.email ?? "").trim();
  const senha = (password || "").trim();

  if (!endereco) {
    throw new AppError(
      "Informe o endereço do InforOS (ex.: https://sualoja.inforos.online).",
      400
    );
  }

  if (!usuario) {
    throw new AppError("Informe o e-mail de acesso ao InforOS.", 400);
  }

  /*
   * Trocar de CONTA ou de ENDEREÇO exige senha nova — a guardada é da conta
   * anterior. É a mesma regra que a conta de e-mail já aprendeu na prática em
   * 2026-09-01: sem ela, a senha antiga é preservada em silêncio e a falha
   * aparece depois como "login recusado", mandando conferir uma senha que
   * está certa, só é de outro lugar.
   */
  const trocou =
    Boolean(existente) &&
    (existente.email.toLowerCase() !== usuario.toLowerCase() ||
      normalizarBaseUrl(existente.baseUrl) !== endereco);

  if ((!existente || trocou) && !senha) {
    throw new AppError(
      trocou
        ? `Ao trocar de conta ou de endereço é preciso informar a senha nova: a guardada é de ${existente.email}.`
        : "Informe a senha de acesso ao InforOS.",
      400
    );
  }

  const campos = {
    baseUrl: endereco,
    email: usuario,
    active: active === undefined ? existente?.active ?? true : Boolean(active),
    // Senha nova zera o diagnóstico: manter o erro velho faria a tela acusar
    // um problema que talvez já não exista.
    ...(senha ? { password: senha, lastError: null, lastCheckedAt: null } : {})
  };

  if (existente) {
    await existente.update(campos as any);
  } else {
    await MaposIntegration.create({ companyId, ...campos } as any);
  }

  // A sessão guardada é da credencial ANTERIOR.
  esquecerSessao(companyId);

  logger.info(`[mapos] empresa ${companyId} conectou o InforOS (${endereco})`);

  return (await mostrar(companyId)) as IntegracaoParaTela;
};

export const remover = async (companyId: number): Promise<void> => {
  esquecerSessao(companyId);
  await MaposIntegration.destroy({ where: { companyId } });
};

/**
 * Prova a credencial sem mexer em nada: faz login e pede UMA O.S.
 *
 * Pedir uma linha é o teste mais barato que exercita o caminho inteiro —
 * login, sessão e o endpoint que o agente vai usar. Não escreve nada no
 * InforOS.
 */
export const testar = async (
  companyId: number
): Promise<{ ok: boolean; total?: number; erro?: string }> => {
  const integracao = await MaposIntegration.findOne({ where: { companyId } });

  if (!integracao) return { ok: false, erro: "Nenhuma conta conectada." };

  try {
    esquecerSessao(companyId);

    const r = await chamarJson(integracao, "os/all", { page: 1, rows: 1 });

    await integracao.update({ lastError: null, lastCheckedAt: new Date() });

    return { ok: true, total: Number(r?.total) || 0 };
  } catch (err: any) {
    await integracao.update({
      lastError: err.message,
      lastCheckedAt: new Date()
    });

    return { ok: false, erro: err.message };
  }
};
