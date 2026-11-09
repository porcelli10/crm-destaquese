import Company from "../models/Company";

/*
 * Empresa PAUSADA (2026-11-09): `Companies.status = false` corta o acesso dos
 * usuários dela ao CRM — login, sessão aberta (isAuth), renovação do token e
 * tempo real. O campo "Status" existia no cadastro desde o atendechat e nada o
 * lia.
 *
 * O que NÃO para: webhooks (as mensagens dos clientes continuam sendo gravadas,
 * para nada se perder enquanto a empresa estiver pausada) e a API externa por
 * token (agente de IA, n8n). Pausar é sobre a equipe entrar no painel.
 *
 * A Empresa 1 é a administradora: nunca é pausada — pausá-la trancaria do lado
 * de fora quem pode reativar as outras.
 */

export const EMPRESA_ADMIN = 1;
export const ERRO_EMPRESA_PAUSADA = "ERR_COMPANY_PAUSED";

const VALIDADE_MS = 30 * 1000;
const cache = new Map<number, { pausada: boolean; ate: number }>();

export const podeSerPausada = (companyId: number | string): boolean =>
  Number(companyId) !== EMPRESA_ADMIN;

/**
 * Responde se a empresa está pausada. Guarda a resposta por 30 s: isto roda em
 * TODA requisição autenticada, e uma consulta por requisição seria o custo
 * multiplicado pelo painel inteiro. Pausar pelo painel esquece a entrada na
 * hora (`esquecerSituacaoDaEmpresa`), então o atraso só existe para mudança
 * feita direto no banco.
 *
 * Na dúvida (falha ao consultar) responde NÃO: uma instabilidade do banco não
 * pode deslogar todas as empresas.
 */
export const empresaEstaPausada = async (
  companyId: number | string | undefined | null
): Promise<boolean> => {
  const id = Number(companyId);
  if (!id || !podeSerPausada(id)) return false;

  const agora = Date.now();
  const guardado = cache.get(id);
  if (guardado && guardado.ate > agora) return guardado.pausada;

  try {
    const empresa = await Company.findByPk(id, { attributes: ["id", "status"] });
    const pausada = Boolean(empresa) && empresa.status === false;
    cache.set(id, { pausada, ate: agora + VALIDADE_MS });
    return pausada;
  } catch (err) {
    return false;
  }
};

export const esquecerSituacaoDaEmpresa = (companyId: number | string): void => {
  cache.delete(Number(companyId));
};
