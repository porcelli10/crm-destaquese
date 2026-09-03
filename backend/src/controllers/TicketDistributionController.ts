import { Request, Response } from "express";

import AppError from "../errors/AppError";
import ListarDistribuicaoService from "../services/TicketDistributionServices/ListarDistribuicaoService";
import SalvarDistribuicaoService from "../services/TicketDistributionServices/SalvarDistribuicaoService";
import TicketDistributionRule from "../models/TicketDistributionRule";

/**
 * A régua de rateio de atendimentos novos.
 *
 * **Só admin, inclusive para LER.** Ela diz quanto do movimento da empresa cai
 * em cada pessoa — é informação de gestão, da mesma classe do Dashboard, dos
 * Relatórios e do Painel Ao vivo, todos fechados pela mesma régua. E quem
 * pudesse gravar mudaria a própria fatia.
 */
const somenteAdmin = (req: Request): void => {
  if (req.user.profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const linhas = await ListarDistribuicaoService(companyId);

  return res.status(200).json(linhas);
};

/**
 * PUT e não POST: a tela manda a lista INTEIRA, que substitui a anterior. Ver
 * `SalvarDistribuicaoService` para o porquê de substituir em vez de
 * reconciliar linha a linha.
 */
export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;
  const { rules } = req.body;

  const salvos = await SalvarDistribuicaoService(companyId, rules || []);

  return res.status(200).json(salvos);
};

/**
 * Zera a contagem sem mexer na composição da régua.
 *
 * O botão existe porque o acerto de contas é automático só quando a
 * composição MUDA (`composicaoMudou`), e há um caso legítimo em que ela não
 * muda e o admin quer recomeçar: alguém voltou de férias, ou a régua andou
 * torta por uma tarde em que metade da equipe estava fora. Sem isto, a única
 * forma de zerar seria mexer num peso e desfazer — que funciona por acidente e
 * ninguém descobre sozinho.
 */
export const reset = async (
  req: Request,
  res: Response
): Promise<Response> => {
  somenteAdmin(req);

  const { companyId } = req.user;

  // O `companyId` entra no WHERE, não numa checagem depois: sem ele o botão
  // zeraria a contagem de todos os clientes do CRM de uma vez.
  await TicketDistributionRule.update(
    { assignedCount: 0, lastAssignedAt: null },
    { where: { companyId } }
  );

  const linhas = await ListarDistribuicaoService(companyId);

  return res.status(200).json(linhas);
};
