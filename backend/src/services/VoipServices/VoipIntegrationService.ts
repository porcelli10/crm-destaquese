import crypto from "crypto";

import AppError from "../../errors/AppError";
import VoipIntegration from "../../models/VoipIntegration";
import User from "../../models/User";
import { cifrar, decifrar } from "../../helpers/segredoDeIntegracao";
import { logger } from "../../utils/logger";
import {
  pedirToken,
  cadastrarCallback,
  removerCallback,
  esquecerToken
} from "./directcallApi";

/**
 * A conta de telefonia da empresa (Directcall).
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
  /** O endereço de status está cadastrado na Directcall? */
  callbackAtivo: boolean;
  /** Só para admin: o token está DENTRO dele. */
  webhookUrl: string | null;
}

/**
 * O endereço público que recebe o status. Sem `BACKEND_URL` devolve nulo,
 * nunca `undefined/public/...` — seria cadastrado na Directcall e nunca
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
    webhookUrl: comSegredos ? urlDoWebhook(integracao) : null
  };
};

export const mostrar = async (companyId: number): Promise<VoipParaTela | null> =>
  paraTela(await VoipIntegration.findOne({ where: { companyId } }), true);

/** A credencial em claro, para quem vai falar com a Directcall. */
export const credencialDe = (
  integracao: VoipIntegration
): { clientId: string; clientSecret: string } | null => {
  const clientSecret = decifrar(integracao.clientSecret);
  if (!clientSecret) return null;
  return { clientId: integracao.clientId, clientSecret };
};

export interface ResultadoDoTeste {
  ok: boolean;
  erro?: string;
  aviso?: string;
}

/**
 * "Testar" pede um token e garante o endereço de status cadastrado.
 *
 * **Não faz ligação nenhuma**: o teste mais barato que prova a credencial é o
 * que não toca telefone de ninguém.
 */
export const testar = async (companyId: number): Promise<ResultadoDoTeste> => {
  const integracao = await VoipIntegration.findOne({ where: { companyId } });
  if (!integracao) return { ok: false, erro: "Nenhuma conta Directcall configurada." };

  const cred = credencialDe(integracao);
  let resultado: ResultadoDoTeste;

  if (!cred) {
    resultado = {
      ok: false,
      erro: "O client_secret guardado não pôde ser lido. Informe-o de novo e salve."
    };
  } else {
    try {
      await pedirToken(cred.clientId, cred.clientSecret, { forcar: true });

      const url = urlDoWebhook(integracao);
      if (!url) {
        resultado = {
          ok: true,
          aviso:
            "Credencial válida, mas o servidor não tem BACKEND_URL: o status das ligações não vai chegar."
        };
      } else if (!integracao.callbackCode) {
        const code = await cadastrarCallback(cred, url);
        await integracao.update({ callbackCode: code || "cadastrado" } as any);
        resultado = { ok: true };
      } else {
        resultado = { ok: true };
      }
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
  clientId,
  clientSecret,
  record,
  active
}: {
  companyId: number;
  clientId?: string;
  clientSecret?: string;
  record?: boolean;
  active?: boolean;
}): Promise<{ integracao: VoipParaTela; teste: ResultadoDoTeste }> => {
  const existente = await VoipIntegration.findOne({ where: { companyId } });

  const id = (clientId ?? existente?.clientId ?? "").trim();
  const segredo = (clientSecret || "").trim();

  if (!id) throw new AppError("Informe o client_id da Directcall.", 400);
  if (!existente && !segredo) {
    throw new AppError("Informe o client_secret da Directcall.", 400);
  }

  if (existente) {
    const trocouConta = id !== existente.clientId;
    await existente.update({
      clientId: id,
      // `undefined` não é gravado: segredo em branco mantém o guardado.
      clientSecret: segredo ? cifrar(segredo) : undefined,
      record: record === undefined ? existente.record : record,
      active: active === undefined ? existente.active : active,
      // Outra conta não tem o nosso endereço de status cadastrado.
      callbackCode: trocouConta ? null : existente.callbackCode,
      lastError: null,
      lastCheckedAt: null
    } as any);
    esquecerToken(existente.clientId);
  } else {
    await VoipIntegration.create({
      companyId,
      provider: "directcall",
      clientId: id,
      clientSecret: cifrar(segredo),
      record: record === undefined ? true : record,
      active: active === undefined ? true : active,
      webhookToken: crypto.randomBytes(16).toString("hex")
    } as any);
    logger.info(`[voip] empresa ${companyId} conectou a conta Directcall`);
  }

  // Testar logo ao salvar: é o que cadastra o endereço de status, e sem ele a
  // ligação sai mas nada volta para o CRM.
  const teste = await testar(companyId);

  return { integracao: (await mostrar(companyId)) as VoipParaTela, teste };
};

export const remover = async (companyId: number): Promise<void> => {
  const existente = await VoipIntegration.findOne({ where: { companyId } });
  if (!existente) return;

  // Best-effort: tirar o nosso endereço da conta dela. Falhar não impede
  // desconectar — um aviso que chegue depois cai num token que não existe
  // mais e recebe 404.
  const cred = credencialDe(existente);
  if (cred && existente.callbackCode && existente.callbackCode !== "cadastrado") {
    try {
      await removerCallback(cred, existente.callbackCode);
    } catch (err: any) {
      logger.warn(`[voip] empresa ${companyId}: não removeu o callback: ${err?.message}`);
    }
  }
  esquecerToken(existente.clientId);
  await existente.destroy();
};

/**
 * O que QUALQUER usuário logado precisa saber para desenhar o botão: se a
 * empresa liga pelo CRM e se ele tem celular cadastrado. Nada de credencial.
 */
export const situacaoParaUsuario = async (
  companyId: number,
  userId: number
): Promise<{ ativo: boolean; temCelular: boolean }> => {
  const [integracao, usuario] = await Promise.all([
    VoipIntegration.findOne({
      where: { companyId },
      attributes: ["id", "active"]
    }),
    User.findOne({
      where: { id: userId, companyId },
      attributes: ["id", "voipPhone"]
    })
  ]);

  return {
    ativo: Boolean(integracao?.active),
    temCelular: Boolean(usuario?.voipPhone)
  };
};
