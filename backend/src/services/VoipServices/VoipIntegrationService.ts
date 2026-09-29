import crypto from "crypto";

import AppError from "../../errors/AppError";
import VoipIntegration from "../../models/VoipIntegration";
import User from "../../models/User";
import { cifrar, decifrar } from "../../helpers/segredoDeIntegracao";
import { logger } from "../../utils/logger";
import { CredencialDeVoz, provedor, provedoresDisponiveis } from "./provedorDeVoz";

/**
 * A conta de telefonia da empresa (BYOA: a loja contrata o provedor e paga a
 * ele direto).
 *
 * **O `clientSecret` nunca volta por API**, nem para admin: a tela recebe só
 * `hasSecret`, e salvar com o campo em branco mantém o guardado — a mesma
 * régua da chave do SMS e do token do ntfy.
 */

export interface VoipParaTela {
  provider: string;
  clientId: string;
  hasSecret: boolean;
  record: boolean;
  active: boolean;
  lastError: string | null;
  lastCheckedAt: Date | null;
  callbackAtivo: boolean;
  deviceId: string | null;
  serverUrl: string | null;
  dialMode: ModoDeDiscagem;
  /** Só para admin: o token está DENTRO dele. */
  webhookUrl: string | null;
}

export type ModoDeDiscagem = "softphone" | "api";
const MODOS: ModoDeDiscagem[] = ["softphone", "api"];

/**
 * Quem disca: o softphone do PC (link `sip:`) ou o click2call do provedor.
 * Valor desconhecido vale `softphone` — é o que funciona sem o provedor.
 */
export const modoDe = (integracao: { dialMode?: string | null }): ModoDeDiscagem =>
  integracao.dialMode === "api" ? "api" : "softphone";

/**
 * O endereço público que recebe o status. Sem `BACKEND_URL` devolve nulo,
 * nunca `undefined/public/...` — seria cadastrado no provedor e nunca
 * chamaria nada.
 */
export const urlDoWebhook = (integracao: VoipIntegration): string | null => {
  const base = (process.env.BACKEND_URL || "").replace(/\/+$/, "");
  if (!base || !integracao.webhookToken) return null;
  return `${base}/public/voip/${integracao.provider}/${integracao.webhookToken}`;
};

export const paraTela = (
  integracao: VoipIntegration | null,
  comSegredos = false
): VoipParaTela | null => {
  if (!integracao) return null;
  return {
    provider: integracao.provider,
    clientId: integracao.clientId,
    hasSecret: Boolean(integracao.clientSecret),
    record: integracao.record,
    active: integracao.active,
    lastError: integracao.lastError,
    lastCheckedAt: integracao.lastCheckedAt,
    callbackAtivo: Boolean(integracao.callbackCode),
    deviceId: integracao.deviceId,
    serverUrl: integracao.serverUrl,
    dialMode: modoDe(integracao),
    webhookUrl: comSegredos ? urlDoWebhook(integracao) : null
  };
};

export const mostrar = async (
  companyId: number
): Promise<{ integracao: VoipParaTela | null; provedores: { nome: string; rotulo: string }[] }> => ({
  integracao: paraTela(await VoipIntegration.findOne({ where: { companyId } }), true),
  provedores: provedoresDisponiveis()
});

/** A credencial em claro, para quem vai falar com o provedor. */
export const credencialDe = (integracao: VoipIntegration): CredencialDeVoz | null => {
  const clientSecret = decifrar(integracao.clientSecret);
  if (!clientSecret) return null;
  return {
    clientId: integracao.clientId,
    clientSecret,
    deviceId: integracao.deviceId,
    serverUrl: integracao.serverUrl
  };
};

export interface ResultadoDoTeste {
  ok: boolean;
  erro?: string;
  aviso?: string;
}

/**
 * "Testar" prova a credencial e garante o endereço de status cadastrado no
 * provedor. **Não faz ligação nenhuma.**
 */
export const testar = async (companyId: number): Promise<ResultadoDoTeste> => {
  const integracao = await VoipIntegration.findOne({ where: { companyId } });
  if (!integracao) return { ok: false, erro: "Nenhuma conta de telefonia configurada." };

  const p = provedor(integracao.provider);
  const cred = credencialDe(integracao);
  let resultado: ResultadoDoTeste;

  if (!p) {
    resultado = { ok: false, erro: "Este provedor de telefonia ainda não está disponível." };
  } else if (!cred) {
    resultado = {
      ok: false,
      erro: "O segredo guardado não pôde ser lido. Informe-o de novo e salve."
    };
  } else {
    try {
      const r = await p.testar(cred, {
        urlDoAviso: urlDoWebhook(integracao),
        callbackCode: integracao.callbackCode
      });
      if (r.callbackCode !== undefined && r.callbackCode !== integracao.callbackCode) {
        await integracao.update({ callbackCode: r.callbackCode } as any);
      }
      resultado = { ok: r.ok, erro: r.erro, aviso: r.aviso };
    } catch (err: any) {
      resultado = { ok: false, erro: err?.message || String(err) };
    }
  }

  await integracao.update({
    lastError: resultado.ok ? resultado.aviso || null : resultado.erro || "falha desconhecida",
    lastCheckedAt: new Date()
  } as any);

  return resultado;
};

export const salvar = async ({
  companyId,
  provider,
  clientId,
  clientSecret,
  record,
  active,
  deviceId,
  serverUrl,
  dialMode
}: {
  companyId: number;
  dialMode?: string;
  deviceId?: string;
  serverUrl?: string;
  provider?: string;
  clientId?: string;
  clientSecret?: string;
  record?: boolean;
  active?: boolean;
}): Promise<{ integracao: VoipParaTela; teste: ResultadoDoTeste }> => {
  const existente = await VoipIntegration.findOne({ where: { companyId } });

  const nome = (provider ?? existente?.provider ?? "").trim();
  if (!provedor(nome)) {
    throw new AppError("Provedor de telefonia ainda não disponível.", 400);
  }

  const id = (clientId ?? existente?.clientId ?? "").trim();
  const segredo = (clientSecret || "").trim();

  if (!id) throw new AppError("Informe o identificador da conta.", 400);
  if (!existente && !segredo) throw new AppError("Informe o segredo da conta.", 400);

  // `undefined` não mexe no gravado; vazio limpa.
  const linha =
    deviceId === undefined ? existente?.deviceId ?? null : String(deviceId).trim() || null;
  const servidor =
    serverUrl === undefined ? existente?.serverUrl ?? null : String(serverUrl).trim() || null;

  if (dialMode !== undefined && !MODOS.includes(dialMode as ModoDeDiscagem)) {
    throw new AppError("Modo de discagem inválido.", 400);
  }
  const modo =
    (dialMode as ModoDeDiscagem) ?? (existente ? modoDe(existente) : "softphone");

  if (existente) {
    const trocouConta = id !== existente.clientId || nome !== existente.provider;
    await existente.update({
      provider: nome,
      clientId: id,
      // `undefined` não é gravado: segredo em branco mantém o guardado.
      clientSecret: segredo ? cifrar(segredo) : undefined,
      record: record === undefined ? existente.record : record,
      active: active === undefined ? existente.active : active,
      deviceId: linha,
      serverUrl: servidor,
      dialMode: modo,
      // Outra conta não tem o nosso endereço de status cadastrado.
      callbackCode: trocouConta ? null : existente.callbackCode,
      lastError: null,
      lastCheckedAt: null
    } as any);
  } else {
    await VoipIntegration.create({
      companyId,
      provider: nome,
      clientId: id,
      clientSecret: cifrar(segredo),
      record: record === undefined ? true : record,
      active: active === undefined ? true : active,
      deviceId: linha,
      serverUrl: servidor,
      dialMode: modo,
      webhookToken: crypto.randomBytes(16).toString("hex")
    } as any);
    logger.info(`[voip] empresa ${companyId} conectou a conta ${nome}`);
  }

  // Testar logo ao salvar: é o que cadastra o endereço de status, e sem ele a
  // ligação sai mas nada volta para o CRM.
  const teste = await testar(companyId);
  const { integracao } = await mostrar(companyId);

  return { integracao: integracao as VoipParaTela, teste };
};

export const remover = async (companyId: number): Promise<void> => {
  const existente = await VoipIntegration.findOne({ where: { companyId } });
  if (!existente) return;

  // Best-effort: tirar o nosso endereço da conta. Um aviso que chegue depois
  // cai num token que não existe mais e recebe 404.
  const p = provedor(existente.provider);
  const cred = credencialDe(existente);
  if (p?.removerCallback && cred && existente.callbackCode) {
    try {
      await p.removerCallback(cred, existente.callbackCode);
    } catch (err: any) {
      logger.warn(`[voip] empresa ${companyId}: não removeu o callback: ${err?.message}`);
    }
  }
  await existente.destroy();
};

/**
 * O que QUALQUER usuário logado precisa saber para desenhar o botão. Conta de
 * um provedor que não está no catálogo não liga — o botão não aparece.
 */
export const situacaoParaUsuario = async (
  companyId: number,
  userId: number
): Promise<{ ativo: boolean; temCelular: boolean; modo: ModoDeDiscagem }> => {
  const [integracao, usuario] = await Promise.all([
    VoipIntegration.findOne({
      where: { companyId },
      attributes: ["id", "active", "provider", "dialMode"]
    }),
    User.findOne({
      where: { id: userId, companyId },
      attributes: ["id", "voipPhone"]
    })
  ]);

  return {
    ativo: Boolean(integracao?.active && provedor(integracao.provider)),
    temCelular: Boolean(usuario?.voipPhone),
    modo: integracao ? modoDe(integracao) : "softphone"
  };
};
