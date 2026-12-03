import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import ServiceOrder from "../../models/ServiceOrder";
import { isValidStatus, statusLabel } from "./serviceOrderStatus";

/**
 * Situações de O.S. criadas pela empresa (2026-12-03, pedido do Fabio).
 *
 * Cada uma EQUIVALE a uma etapa fixa (`baseStatus`) e aparece no quadro logo
 * depois dela. A O.S. guarda as duas coisas: o `status` (a etapa fixa, que
 * continua mandando em aviso ao cliente, Caixa, venda, comissão, prazo e
 * lembretes) e o `situationId` (o nome que a loja vê).
 *
 * Por isso trocar entre situações da MESMA etapa não dispara nada: para o
 * sistema a O.S. não mudou de etapa. Só o histórico registra.
 */

export const TETO_DE_SITUACOES = 30;
const COR_PADRAO = "#6B7280";

export const corValida = (cor: unknown): string => {
  const c = String(cor ?? "").trim();
  return /^#[0-9a-fA-F]{6}$/.test(c) ? c : COR_PADRAO;
};

const nomeLimpo = (nome: unknown): string =>
  String(nome ?? "").replace(/\s+/g, " ").trim().slice(0, 60);

export const listarSituacoes = async (companyId: number): Promise<ServiceOrderSituation[]> =>
  ServiceOrderSituation.findAll({
    where: { companyId },
    order: [["position", "ASC"], ["id", "ASC"]]
  });

const conferir = async (
  companyId: number,
  dados: { name?: unknown; baseStatus?: unknown },
  ignorarId?: number
) => {
  const name = nomeLimpo(dados.name);
  if (!name) throw new AppError("Dê um nome para a situação.", 400);
  const baseStatus = String(dados.baseStatus ?? "").trim();
  if (!isValidStatus(baseStatus)) {
    throw new AppError("Escolha a etapa a que a situação equivale.", 400);
  }
  // Maiúscula e espaço não contam: "Aguardando peça" e "aguardando  peça" são a mesma.
  const mesmas = await ServiceOrderSituation.findAll({
    where: { companyId, ...(ignorarId ? { id: { [Op.ne]: ignorarId } } : {}) },
    attributes: ["id", "name"]
  });
  if (mesmas.some(s => nomeLimpo(s.name).toLowerCase() === name.toLowerCase())) {
    throw new AppError(`Já existe uma situação chamada "${name}".`, 400);
  }
  if (name.toLowerCase() === statusLabel(baseStatus).toLowerCase()) {
    throw new AppError(`"${name}" já é uma etapa fixa. Escolha outro nome.`, 400);
  }
  return { name, baseStatus };
};

export const criarSituacao = async (
  companyId: number,
  dados: { name?: unknown; color?: unknown; baseStatus?: unknown }
): Promise<ServiceOrderSituation> => {
  const total = await ServiceOrderSituation.count({ where: { companyId } });
  if (total >= TETO_DE_SITUACOES) {
    throw new AppError(`Limite de ${TETO_DE_SITUACOES} situações por empresa.`, 400);
  }
  const { name, baseStatus } = await conferir(companyId, dados);
  const ultima = (await ServiceOrderSituation.max("position", { where: { companyId } })) as number | null;
  return ServiceOrderSituation.create({
    companyId,
    name,
    baseStatus,
    color: corValida(dados.color),
    position: (Number(ultima) || 0) + 1
  } as any);
};

export const atualizarSituacao = async (
  companyId: number,
  id: number,
  dados: { name?: unknown; color?: unknown; baseStatus?: unknown; position?: unknown }
): Promise<ServiceOrderSituation> => {
  const situacao = await ServiceOrderSituation.findOne({ where: { id, companyId } });
  if (!situacao) throw new AppError("Situação não encontrada.", 404);
  const { name, baseStatus } = await conferir(
    companyId,
    {
      name: dados.name !== undefined ? dados.name : situacao.name,
      baseStatus: dados.baseStatus !== undefined ? dados.baseStatus : situacao.baseStatus
    },
    situacao.id
  );
  /*
   * Trocar a etapa equivalente de uma situação EM USO mudaria em massa o status
   * das O.S. dela — e cada uma dispararia aviso, Caixa ou venda. Recusado: quem
   * quer outra etapa cria outra situação e move as O.S.
   */
  if (baseStatus !== situacao.baseStatus) {
    const emUso = await ServiceOrder.count({ where: { companyId, situationId: situacao.id } });
    if (emUso) {
      throw new AppError(
        `Esta situação tem ${emUso} O.S. Para mudar a etapa equivalente, crie outra situação e mova as O.S. para ela.`,
        400
      );
    }
  }
  const position = Number(dados.position);
  await situacao.update({
    name,
    baseStatus,
    color: dados.color !== undefined ? corValida(dados.color) : situacao.color,
    ...(Number.isInteger(position) ? { position } : {})
  });
  return situacao;
};

/** Apagar devolve as O.S. dela à etapa fixa (FK SET NULL); nada é perdido. */
export const apagarSituacao = async (companyId: number, id: number): Promise<number> => {
  const situacao = await ServiceOrderSituation.findOne({ where: { id, companyId } });
  if (!situacao) throw new AppError("Situação não encontrada.", 404);
  const [devolvidas] = await ServiceOrder.update(
    { situationId: null } as any,
    { where: { companyId, situationId: situacao.id }, silent: true }
  );
  await situacao.destroy();
  return devolvidas;
};

/**
 * O que o `situationId` do corpo faz com a O.S. `undefined` = não mexe; nulo
 * ou vazio = volta à etapa fixa; id = a situação (da EMPRESA) e o status vira
 * a etapa dela. O `companyId` entra na BUSCA: um id solto não pode pendurar na
 * O.S. a situação de outra empresa.
 */
export const resolverSituacao = async (
  companyId: number,
  situationId: unknown
): Promise<{ situationId: number | null; status?: string; nome?: string } | undefined> => {
  if (situationId === undefined) return undefined;
  if (situationId === null || situationId === "" || situationId === 0 || situationId === "0") {
    return { situationId: null };
  }
  const id = Number(situationId);
  if (!Number.isInteger(id) || id <= 0) throw new AppError("Situação inválida.", 400);
  const situacao = await ServiceOrderSituation.findOne({ where: { id, companyId } });
  if (!situacao) throw new AppError("Situação não encontrada.", 404);
  return { situationId: situacao.id, status: situacao.baseStatus, nome: situacao.name };
};
