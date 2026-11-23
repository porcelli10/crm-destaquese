import { Request, Response } from "express";

import AppError from "../errors/AppError";
import TicketsReportService from "../services/ReportService/TicketsReportService";
import MarginReportService from "../services/ReportService/MarginReportService";
import ResumoParaApiService from "../services/ReportService/ResumoParaApiService";
import CampanhasDaEmpresaService from "../services/ReportService/CampanhasDaEmpresaService";
import PaginasDaEmpresaService from "../services/ReportService/PaginasDaEmpresaService";
import RelatorioDeVendedoresService from "../services/ReportService/RelatorioDeVendedoresService";
import RelatorioDeSatisfacaoService from "../services/SatisfactionSurveyServices/RelatorioDeSatisfacaoService";
import LeadsDeTrafegoViaApiService from "../services/ReportService/LeadsDeTrafegoViaApiService";
import FechamentosDoMesService, { MES_VALIDO } from "../services/ReportService/FechamentosDoMesService";
import OrcamentosEnviadosService from "../services/ReportService/OrcamentosEnviadosService";
import MarcarDecisaoDoOrcamentoService from "../services/ReportService/MarcarDecisaoDoOrcamentoService";
import { resolverPeriodo, inicioDoDia, fimDoDia } from "../helpers/periodoDoRelatorio";
import Whatsapp from "../models/Whatsapp";

export const tickets = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Relatório mostra o atendimento da empresa inteira — mesma régua do
  // Dashboard, que já é admin ("dashboard:view" nas regras do frontend).
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const {
    dateFrom,
    dateTo,
    tagIds,
    tagMode,
    queueIds,
    userIds,
    whatsappIds,
    closeReasonIds,
    platforms,
    campaigns,
    pages,
    outcome,
    answeredVia,
    scheduled,
    supportWait,
    status,
    pageNumber,
    pageSize
  } = req.query as any;

  const report = await TicketsReportService({
    companyId,
    dateFrom,
    dateTo,
    tagIds,
    tagMode,
    queueIds,
    userIds,
    whatsappIds,
    closeReasonIds,
    platforms,
    campaigns,
    pages,
    outcome,
    answeredVia,
    scheduled,
    supportWait,
    status,
    pageNumber,
    pageSize
  });

  return res.json(report);
};

/*
 * GET /reports/campaigns — as campanhas que já trouxeram lead, para o filtro.
 *
 * Admin, como o resto: a lista diz quais anúncios a empresa roda.
 */
export const campaigns = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return res.json(await CampanhasDaEmpresaService(companyId));
};

/*
 * GET /reports/pages — as páginas do site que já trouxeram lead, para o filtro.
 * Admin, como a lista de campanhas.
 */
export const pages = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  return res.json(await PaginasDaEmpresaService(companyId));
};

/*
 * GET /reports/margin — margem por O.S. concluida.
 *
 * Admin, como o resto dos relatorios: custo de peca nao e numero para a equipe
 * toda ver.
 */
export const margin = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { dateFrom, dateTo, technicianId } = req.query as any;

  return res.json(
    await MarginReportService({ companyId, dateFrom, dateTo, technicianId })
  );
};

/*
 * GET /api/reports/summary — o resumo dos Relatorios para quem chama de fora.
 *
 * Autenticada por `tokenAuth` (Bearer = token da CONEXAO), a mesma regua de
 * `/api/products/search` e `/api/kanban/lead`. Nao ha `companyId` na query
 * string de proposito: a empresa vem da conexao, e aceita-lo aqui
 * transformaria um token qualquer numa chave para o movimento de todos os
 * clientes do CRM.
 *
 * Repare que `tokenAuth` SUBSTITUI o `req.params` inteiro por
 * `{ whatsappId }` — por isso todo parametro desta rota vem de `req.query`,
 * como nas outras rotas externas.
 *
 * O profile de admin que as rotas do painel exigem nao tem correspondente
 * aqui: quem autentica e uma conexao, nao uma pessoa. O que faz o papel da
 * permissao e o token estar no stack file / no agente, e nao no navegador de
 * um atendente.
 */
export const summaryViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };

  const {
    periodo,
    dateFrom,
    dateTo,
    conexao,
    status,
    tagIds,
    tagMode,
    queueIds,
    userIds,
    whatsappIds,
    closeReasonIds,
    platforms,
    campaigns,
    pages,
    outcome,
    answeredVia,
    scheduled,
    supportWait
  } = req.query as any;

  return res.json(
    await ResumoParaApiService({
      whatsappId,
      periodo,
      dateFrom,
      dateTo,
      conexao,
      status,
      tagIds,
      tagMode,
      queueIds,
      userIds,
      whatsappIds,
      closeReasonIds,
      platforms,
      campaigns,
      pages,
      outcome,
      answeredVia,
      scheduled,
      supportWait
    })
  );
};

/**
 * GET /reports/sellers?dateFrom=AAAA-MM-DD&dateTo=AAAA-MM-DD
 *
 * Relatório de vendedores, por dia. Quem não é admin recebe só a própria
 * linha — decidido aqui, não na tela. Teto de 93 dias: é uma linha por dia
 * por vendedor, e acima de um trimestre a tabela deixa de ser lida.
 */
/*
 * GET /reports/satisfaction — a pesquisa de satisfação no período: envios,
 * respostas, média e a nota por atendente. Admin, a régua dos Relatórios.
 */
export const satisfaction = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string };
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateFrom || !dateTo || !dia.test(dateFrom) || !dia.test(dateTo) || dateFrom > dateTo) {
    throw new AppError("Informe dateFrom e dateTo no formato AAAA-MM-DD.", 400);
  }

  return res.json(
    await RelatorioDeSatisfacaoService({ companyId, dateFrom, dateTo })
  );
};

export const sellers = async (req: Request, res: Response): Promise<Response> => {
  const { dateFrom, dateTo } = req.query as { dateFrom?: string; dateTo?: string };
  const dia = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateFrom || !dateTo || !dia.test(dateFrom) || !dia.test(dateTo) || dateFrom > dateTo) {
    throw new AppError("Informe dateFrom e dateTo no formato AAAA-MM-DD.", 400);
  }
  const dias = (Date.parse(dateTo) - Date.parse(dateFrom)) / 86400000;
  if (dias > 92) {
    throw new AppError("Escolha um período de até 93 dias.", 400);
  }

  const relatorio = await RelatorioDeVendedoresService({
    companyId: req.user.companyId,
    dateFrom,
    dateTo,
    userId: Number(req.user.id),
    admin: req.user.profile === "admin"
  });

  return res.status(200).json(relatorio);
};

/** O mês pedido, ou o corrente (Brasília) quando não veio. */
const mesPedido = (bruto: unknown): string => {
  if (bruto === undefined || bruto === null || bruto === "") {
    return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 7);
  }
  if (!MES_VALIDO.test(String(bruto))) {
    throw new AppError("Informe o mês no formato AAAA-MM.", 400);
  }
  return String(bruto);
};

/**
 * GET /reports/closings?month=AAAA-MM — os fechamentos do mês: quem entrou
 * numa coluna de fechamento, quando, com que valor e tipo (2026-10-26). Admin,
 * a régua dos Relatórios.
 */
export const closings = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const mes = mesPedido((req.query as { month?: string }).month);
  return res.status(200).json(await FechamentosDoMesService({ companyId, mes }));
};

/**
 * GET /api/reports/closings?month=AAAA-MM — o mesmo relatório pela API
 * externa (é daqui que o Sistema Financeiro da Destaque-se lê as novas
 * aquisições). A empresa vem da conexão do token, como no `summary`.
 */
export const closingsViaApi = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const conexao = await Whatsapp.findByPk(whatsappId, { attributes: ["id", "companyId"] });
  if (!conexao) {
    throw new AppError("Acesso não permitido", 401);
  }
  const mes = mesPedido((req.query as { month?: string }).month);
  return res.status(200).json(await FechamentosDoMesService({ companyId: conexao.companyId, mes }));
};

/**
 * GET /api/reports/leads-trafego?horas=24 | ?desde=<ISO> — os leads de tráfego
 * pago (Google/Meta) da janela, um por atendimento, com ficha e situação. É o
 * que o Rafael manda todo dia no grupo do cliente (14/10/2026). Mesma régua
 * de autenticação do `summary`: a empresa vem da conexão do token.
 */
export const leadsDeTrafegoViaApi = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const { horas, desde } = req.query as { horas?: string; desde?: string };
  const dados = await LeadsDeTrafegoViaApiService({
    whatsappId,
    horas: horas ? Number(horas) : undefined,
    desde: desde ? String(desde) : undefined
  });
  return res.status(200).json(dados);
};

/**
 * GET /reports/budgets?periodo=30d | dateFrom&dateTo — os orçamentos enviados
 * pelo Kanban no período e o retorno de cada um (2026-11-23). Admin, a régua
 * dos Relatórios.
 */
export const budgets = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  let periodo;
  try {
    periodo = resolverPeriodo(req.query as any);
  } catch (err) {
    throw new AppError(err.message, 400);
  }
  const de = periodo.dateFrom || null;
  const ate = periodo.dateTo || null;
  return res.status(200).json(
    await OrcamentosEnviadosService({
      companyId,
      inicio: de ? inicioDoDia(de) : null,
      fim: ate ? fimDoDia(ate) : null,
      de,
      ate
    })
  );
};

/**
 * POST /reports/budgets/:ticketId/decision { decisao: "aprovado" | "recusado" | null }
 * — o botão da linha do painel de Orçamentos. Admin, como o painel.
 */
export const budgetDecision = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile, id } = req.user;
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const ticketId = Number(req.params.ticketId);
  if (!Number.isInteger(ticketId) || ticketId <= 0) {
    throw new AppError("Atendimento inválido.", 400);
  }
  const bruto = (req.body || {}).decisao;
  const decisao = bruto === undefined || bruto === "" ? null : bruto;
  return res.status(200).json(
    await MarcarDecisaoDoOrcamentoService({ ticketId, companyId, userId: Number(id), decisao })
  );
};
