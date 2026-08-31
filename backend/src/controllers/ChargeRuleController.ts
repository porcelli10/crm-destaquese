import { Request, Response } from "express";

import AppError from "../errors/AppError";
import {
  aplicarSugerida,
  mostrar,
  salvarAjustes,
  salvarEtapas
} from "../services/FinancialServices/ChargeRuleService";
import { executarReguaDaEmpresa } from "../services/FinancialServices/ExecutarReguaDeCobrancaService";
import { ETAPAS_SUGERIDAS } from "../helpers/reguaDeCobranca";
import ListarDisparosService from "../services/FinancialServices/ListarDisparosService";

/**
 * A régua de cobrança automática.
 *
 * **Tudo aqui é de admin, inclusive LER.** A régua decide quem recebe cobrança
 * e quanto a loja gasta com isso; é configuração da empresa, na mesma régua
 * dos avisos de O.S., do texto de cobrança e dos webhooks de automação.
 */

const exigirAdmin = (req: Request) => {
  if (req.user.profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

/** GET /finance/charge-rule */
export const index = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json({
    ...(await mostrar(req.user.companyId)),
    sugeridas: ETAPAS_SUGERIDAS
  });
};

/** PUT /finance/charge-rule — grava a lista INTEIRA, numa transação. */
export const update = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json(
    await salvarEtapas({
      companyId: req.user.companyId,
      etapas: req.body?.etapas || []
    })
  );
};

/** PUT /finance/charge-rule/settings — o interruptor e os dois tetos. */
export const settings = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const { ligada, tetoPorRodada, maxDiasDeAtraso } = req.body || {};

  return res.json(
    await salvarAjustes({
      companyId: req.user.companyId,
      ligada: ligada === undefined ? undefined : Boolean(ligada),
      tetoPorRodada:
        tetoPorRodada === undefined ? undefined : Number(tetoPorRodada),
      maxDiasDeAtraso:
        maxDiasDeAtraso === undefined ? undefined : Number(maxDiasDeAtraso)
    })
  );
};

/** POST /finance/charge-rule/apply-suggested */
export const applySuggested = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  return res.json(await aplicarSugerida(req.user.companyId));
};

/**
 * POST /finance/charge-rule/simulate
 *
 * Responde "o que aconteceria se eu ligasse isto?" sem mandar nada e sem
 * gravar disparo nenhum. É o `--simular` dos scripts deste projeto, e existe
 * porque a alternativa é a loja descobrir a régua errada pelo WhatsApp do
 * cliente — onde não tem desfazer.
 */
export const simulate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  return res.json(
    await executarReguaDaEmpresa({
      companyId: req.user.companyId,
      simulacao: true
    })
  );
};

/**
 * POST /finance/charge-rule/run
 *
 * Roda a régua AGORA, de verdade. O job já faz isso de dez em dez minutos;
 * este botão existe para quem acabou de configurar e não quer esperar — e
 * para o teste em produção, que é como este projeto confere um deploy.
 */
export const run = async (req: Request, res: Response): Promise<Response> => {
  exigirAdmin(req);

  return res.json(
    await executarReguaDaEmpresa({ companyId: req.user.companyId })
  );
};

/**
 * GET /finance/charge-dispatches
 *
 * O histórico de cobranças enviadas. Admin, como o resto da régua: a lista
 * mostra o que foi mandado ao cliente de toda a empresa.
 */
export const dispatches = async (
  req: Request,
  res: Response
): Promise<Response> => {
  exigirAdmin(req);

  const { origem, entregue, pagina, porPagina } = req.query as any;

  return res.json(
    await ListarDisparosService({
      companyId: req.user.companyId,
      origem,
      entregue,
      pagina: Number(pagina) || 1,
      porPagina: Number(porPagina) || undefined
    })
  );
};
