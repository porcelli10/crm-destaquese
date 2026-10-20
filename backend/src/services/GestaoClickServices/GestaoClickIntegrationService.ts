import AppError from "../../errors/AppError";
import GestaoClickIntegration from "../../models/GestaoClickIntegration";
import { cifrar } from "../../helpers/segredoDeIntegracao";
import {
  BASE_PADRAO,
  chamarGestaoClick,
  normalizarBaseUrl
} from "./gestaoClickClient";
import { logger } from "../../utils/logger";

export interface GestaoClickParaTela {
  baseUrl: string;
  accessToken: string;
  hasSecret: boolean;
  active: boolean;
  cadastrarLeads: boolean;
  abrirOs: boolean;
  osSituacaoInicialId: string | null;
  osVendedorId: string | null;
  lastError: string | null;
  lastCheckedAt: Date | null;
}

/**
 * O secret NUNCA sai por API — a tela recebe só `hasSecret`. O access-token
 * sai inteiro: sozinho ele não autentica nada, e a pessoa precisa conferir
 * qual colou.
 */
const paraTela = (
  r: GestaoClickIntegration | null
): GestaoClickParaTela | null =>
  r
    ? {
        baseUrl: r.baseUrl,
        accessToken: r.accessToken,
        hasSecret: Boolean(r.secretToken),
        active: r.active,
        cadastrarLeads: r.cadastrarLeads,
        abrirOs: r.abrirOs,
        osSituacaoInicialId: r.osSituacaoInicialId || null,
        osVendedorId: r.osVendedorId || null,
        lastError: r.lastError || null,
        lastCheckedAt: r.lastCheckedAt || null
      }
    : null;

export const mostrar = async (
  companyId: number
): Promise<GestaoClickParaTela | null> =>
  paraTela(await GestaoClickIntegration.findOne({ where: { companyId } }));

export const salvar = async ({
  companyId,
  baseUrl,
  accessToken,
  secretToken,
  active,
  cadastrarLeads,
  abrirOs,
  osSituacaoInicialId,
  osVendedorId
}: {
  companyId: number;
  baseUrl?: string;
  accessToken?: string;
  secretToken?: string;
  active?: boolean;
  cadastrarLeads?: boolean;
  abrirOs?: boolean;
  osSituacaoInicialId?: string | null;
  osVendedorId?: string | null;
}): Promise<GestaoClickParaTela> => {
  const existente = await GestaoClickIntegration.findOne({
    where: { companyId }
  });

  const endereco = normalizarBaseUrl(
    baseUrl ?? existente?.baseUrl ?? BASE_PADRAO
  );
  const token = (accessToken ?? existente?.accessToken ?? "").trim();
  const segredo = (secretToken || "").trim();

  if (!token) throw new AppError("Informe o access-token do GestãoClick.", 400);

  // Token novo exige secret novo: o guardado é do par anterior.
  const trocou = Boolean(existente) && existente.accessToken !== token;
  if ((!existente || trocou) && !segredo) {
    throw new AppError(
      trocou
        ? "Ao trocar o access-token, informe também o secret-access-token novo."
        : "Informe o secret-access-token do GestãoClick.",
      400
    );
  }

  // Secret NOVO só entra depois que o GestãoClick aceita o par (20/10/2026): o
  // navegador preencheu o campo com a senha do login do CRM (7 caracteres), o
  // salvar aceitou, e a consulta de O.S. e o cadastro de leads pararam calados.
  if (segredo) {
    try {
      await chamarGestaoClick(
        { baseUrl: endereco, accessToken: token, secretToken: cifrar(segredo) } as any,
        "get",
        "clientes",
        { params: { limite: 1 } }
      );
    } catch (err: any) {
      throw new AppError(
        `O GestãoClick não aceitou estes tokens, e nada foi salvo: ${err?.message || "erro"}`,
        400
      );
    }
  }

  const campos: any = {
    baseUrl: endereco,
    accessToken: token,
    active: active === undefined ? existente?.active ?? true : Boolean(active),
    cadastrarLeads:
      cadastrarLeads === undefined
        ? existente?.cadastrarLeads ?? false
        : Boolean(cadastrarLeads),
    abrirOs: abrirOs === undefined ? existente?.abrirOs ?? false : Boolean(abrirOs),
    // Ausente não mexe; vazio/nulo limpa. Só dígitos: é um id do GestãoClick.
    ...(osSituacaoInicialId !== undefined
      ? { osSituacaoInicialId: idDoGestaoClick(osSituacaoInicialId) }
      : {}),
    ...(osVendedorId !== undefined ? { osVendedorId: idDoGestaoClick(osVendedorId) } : {}),
    ...(segredo
      ? { secretToken: cifrar(segredo), lastError: null, lastCheckedAt: null }
      : {})
  };

  // Ligar sem situação inicial não liga: o agente diria ao cliente que abriu a
  // O.S. e a criação falharia em toda conversa.
  const situacaoFinal =
    campos.osSituacaoInicialId !== undefined
      ? campos.osSituacaoInicialId
      : existente?.osSituacaoInicialId || null;
  if (campos.abrirOs && !situacaoFinal) {
    throw new AppError(
      "Escolha a situação em que a O.S. aberta pelo agente vai nascer.",
      400
    );
  }

  if (existente) await existente.update(campos);
  else await GestaoClickIntegration.create({ companyId, ...campos });

  logger.info(`[gestaoclick] empresa ${companyId} salvou a integração`);
  return (await mostrar(companyId)) as GestaoClickParaTela;
};

const idDoGestaoClick = (v: any): string | null => {
  const limpo = String(v ?? "").trim();
  return /^\d{1,20}$/.test(limpo) ? limpo : null;
};

/**
 * As situações de O.S. e os funcionários da loja, para os seletores da tela.
 * Só leitura.
 */
export const opcoesDaOs = async (
  companyId: number
): Promise<{ situacoes: { id: string; nome: string }[]; funcionarios: { id: string; nome: string }[] }> => {
  const integracao = await GestaoClickIntegration.findOne({ where: { companyId } });
  if (!integracao) throw new AppError("Nenhuma conta do GestãoClick conectada.", 400);

  const s = await chamarGestaoClick(integracao, "get", "situacoes_ordens_servicos");
  const f = await chamarGestaoClick(integracao, "get", "funcionarios", { params: { limite: 100 } });
  const lista = (r: any) =>
    (Array.isArray(r?.data) ? r.data : [])
      .filter((x: any) => x?.id && x?.nome)
      .map((x: any) => ({ id: String(x.id), nome: String(x.nome) }));
  return { situacoes: lista(s), funcionarios: lista(f) };
};

export const remover = async (companyId: number): Promise<void> => {
  await GestaoClickIntegration.destroy({ where: { companyId } });
};

/**
 * Prova os tokens sem escrever nada: pede UM cliente e UMA O.S. — os dois
 * endpoints que o agente usa.
 */
export const testar = async (
  companyId: number
): Promise<{ ok: boolean; clientes?: number; ordens?: number; erro?: string }> => {
  const integracao = await GestaoClickIntegration.findOne({
    where: { companyId }
  });
  if (!integracao) return { ok: false, erro: "Nenhuma conta conectada." };

  try {
    const c = await chamarGestaoClick(integracao, "get", "clientes", {
      params: { limite: 1 }
    });
    const o = await chamarGestaoClick(integracao, "get", "ordens_servicos", {
      params: { limite: 1 }
    });
    await integracao.update({ lastError: null, lastCheckedAt: new Date() } as any);
    return {
      ok: true,
      clientes: Number(c?.meta?.total_registros) || 0,
      ordens: Number(o?.meta?.total_registros) || 0
    };
  } catch (err: any) {
    await integracao.update({
      lastError: err.message,
      lastCheckedAt: new Date()
    } as any);
    return { ok: false, erro: err.message };
  }
};
