import { Request, Response } from "express";

import AppError from "../errors/AppError";
import FunilDeCliquesService from "../services/LeadOriginServices/FunilDeCliquesService";
import { resolverPeriodo } from "../helpers/periodoDoRelatorio";
import SugerirMarcadoresService from "../services/LeadOriginServices/SugerirMarcadoresService";
import SalvarRegraDeOrigemService from "../services/LeadOriginServices/SalvarRegraDeOrigemService";
import ListarRegrasDeOrigemService from "../services/LeadOriginServices/ListarRegrasDeOrigemService";
import AplicarRegraAoHistoricoService from "../services/LeadOriginServices/AplicarRegraAoHistoricoService";
import LeadOriginRule from "../models/LeadOriginRule";
import TicketOrigin from "../models/TicketOrigin";
import { esquecerRegrasDaEmpresa } from "../services/LeadOriginServices/cacheDeRegras";
import { PLATAFORMAS_DE_ORIGEM } from "../helpers/plataformasDeOrigem";
import { chavePublicaDaEmpresa } from "../services/LeadOriginServices/cliquesDeOrigem";

/**
 * Só admin. A régua é a do resto da configuração da empresa: confirmar uma
 * frase reclassifica centenas de atendimentos de uma vez e muda o que os
 * relatórios contam — não é decisão de quem está atendendo.
 */
const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const sugestoes = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;
  const { dias, limite } = req.query as any;

  const marcadores = await SugerirMarcadoresService({
    companyId,
    dias: dias ? Number(dias) : undefined,
    limite: limite ? Number(limite) : undefined
  });

  return res.status(200).json({ marcadores, plataformas: PLATAFORMAS_DE_ORIGEM });
};

/**
 * O funil da landing: cliques, conversas e de onde vieram os atendimentos.
 * Período por atalho (`periodo=7d|30d|mes|...`) ou `dateFrom`/`dateTo`; o
 * padrão é 30 dias, nunca "tudo" — o mesmo cuidado da API dos relatórios.
 */
export const cliques = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;

  let periodo;
  try {
    periodo = resolverPeriodo(req.query as any);
  } catch (err) {
    throw new AppError(err.message, 400);
  }

  const resultado = await FunilDeCliquesService({
    companyId,
    dateFrom: periodo.dateFrom,
    dateTo: periodo.dateTo
  });

  return res.status(200).json({ ...resultado, atalho: periodo.atalho });
};

export const index = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;

  return res.status(200).json({
    regras: await ListarRegrasDeOrigemService(companyId),
    plataformas: PLATAFORMAS_DE_ORIGEM,
    /*
     * A chave que vai no JavaScript da landing page, criada na primeira vez
     * que alguém abre esta tela.
     *
     * Ela é PÚBLICA por desenho — fica no código-fonte de um site que qualquer
     * um lê. O que ela permite é gravar um clique com prazo de 30 dias, e nada
     * mais. Não a confunda com o token da conexão, que lê o catálogo inteiro
     * pelo `/api/products/search` e jamais pode ir para uma página.
     */
    chavePublica: await chavePublicaDaEmpresa(companyId),
    backendUrl: process.env.BACKEND_URL || ""
  });
};

export const store = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId, id: userId } = req.user;
  const { marcador, exemplo, plataforma, campanha, status } = req.body;

  if (!marcador) throw new AppError("ERR_LEAD_ORIGIN_MARKER_REQUIRED");

  const { rule, atendimentosMarcados } = await SalvarRegraDeOrigemService({
    companyId,
    userId: Number(userId),
    marcador,
    exemplo,
    plataforma,
    campanha,
    status
  });

  return res.status(200).json({ rule, atendimentosMarcados });
};

/**
 * Reaplicar uma regra que já existe. Serve para o caso em que o cache de outra
 * réplica ainda não tinha a regra quando as mensagens chegaram — e para quem
 * quiser conferir o número sem mexer em nada.
 */
export const reaplicar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;
  const { ruleId } = req.params;

  const rule = await LeadOriginRule.findOne({
    where: { id: Number(ruleId), companyId }
  });
  if (!rule) throw new AppError("ERR_LEAD_ORIGIN_RULE_NOT_FOUND", 404);

  const atendimentosMarcados = await AplicarRegraAoHistoricoService(rule);

  return res.status(200).json({ rule, atendimentosMarcados });
};

/**
 * Apagar a regra apaga a atribuição junto.
 *
 * A FK é `SET NULL`, então sem isto as origens ficariam órfãs: o card
 * continuaria dizendo "Google · Campanha X" com a regra que o disse já
 * removida, e não haveria como refazer nem desfazer. Quem quer parar de
 * atribuir sem perder o histórico marca como "ignorada" — que também remove,
 * mas deixa a frase fora das sugestões.
 */
export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);
  const { companyId } = req.user;
  const { ruleId } = req.params;

  const rule = await LeadOriginRule.findOne({
    where: { id: Number(ruleId), companyId }
  });
  if (!rule) throw new AppError("ERR_LEAD_ORIGIN_RULE_NOT_FOUND", 404);

  await TicketOrigin.destroy({ where: { ruleId: rule.id, companyId } });
  await rule.destroy();
  esquecerRegrasDaEmpresa(companyId);

  return res.status(200).json({ ok: true });
};
