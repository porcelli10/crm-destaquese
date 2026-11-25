import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import sequelize from "../../database";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import Setting from "../../models/Setting";
import User from "../../models/User";
import TechnicianCommissionClosing from "../../models/TechnicianCommissionClosing";
import { logger } from "../../utils/logger";
import {
  BaseDaComissao,
  CHAVE_DA_BASE_DO_TECNICO,
  CHAVE_DO_PERCENTUAL_DO_TECNICO,
  baseValida,
  regraDoTecnico,
  valorDaBase,
  valorDaComissao
} from "../../helpers/comissaoDoTecnico";
import { percentualValido } from "../../helpers/comissaoDaVenda";
import { ehDataCivil, fimDoDia, inicioDoDia } from "../../helpers/periodoDoRelatorio";

/**
 * Comissão do técnico sobre a O.S. Regras puras em
 * `helpers/comissaoDoTecnico.ts`.
 *
 * O que fica gravado na O.S. (colunas `commission*`) é a fotografia: quem
 * recebe, o %, a base, o valor da base e o valor. É ela que o relatório
 * semanal lê — nunca um recálculo com o % de hoje.
 */

const STATUS_QUE_GERA = "concluido";

export const configuracaoDaEmpresa = async (
  companyId: number
): Promise<{ rate: number | null; base: BaseDaComissao }> => {
  const linhas = await Setting.findAll({
    where: {
      companyId,
      key: [CHAVE_DO_PERCENTUAL_DO_TECNICO, CHAVE_DA_BASE_DO_TECNICO]
    }
  });
  const valor = (k: string) => linhas.find(l => l.key === k)?.value;
  return {
    rate: percentualValido(valor(CHAVE_DO_PERCENTUAL_DO_TECNICO)),
    base: baseValida(valor(CHAVE_DA_BASE_DO_TECNICO)) || "servico"
  };
};

export const SalvarConfiguracaoDaEmpresaService = async (
  companyId: number,
  corpo: { rate?: unknown; base?: unknown }
) => {
  const gravar = async (key: string, value: string | null) => {
    const linha = await Setting.findOne({ where: { companyId, key } });
    if (value === null) {
      if (linha) await linha.destroy();
      return;
    }
    if (linha) await linha.update({ value });
    else await Setting.create({ companyId, key, value } as any);
  };

  if (corpo.rate !== undefined) {
    const vazio = corpo.rate === null || String(corpo.rate).trim() === "";
    const rate = percentualValido(corpo.rate);
    if (!vazio && rate === null) {
      throw new AppError("A comissão deve ser um percentual entre 0 e 100.", 400);
    }
    await gravar(CHAVE_DO_PERCENTUAL_DO_TECNICO, vazio ? null : String(rate));
  }
  if (corpo.base !== undefined) {
    const base = baseValida(corpo.base);
    if (!base) throw new AppError("Base inválida: use mão de obra ou total.", 400);
    await gravar(CHAVE_DA_BASE_DO_TECNICO, base);
  }
  return configuracaoDaEmpresa(companyId);
};

const SEM_COMISSAO = {
  commissionUserId: null,
  commissionRate: null,
  commissionBase: null,
  commissionBaseValue: null,
  commissionAmount: null,
  commissionAt: null
};

/**
 * Grava (ou limpa) a comissão da O.S. depois de uma alteração. NUNCA lança:
 * roda depois de o status já ter mudado, e falhar aqui não pode desfazer a
 * O.S. Paga, não mexe em nada.
 */
export const RegistrarComissaoDoTecnicoService = async (
  serviceOrderId: number,
  companyId: number
): Promise<void> => {
  try {
    const os = await ServiceOrder.findOne({
      where: { id: serviceOrderId, companyId },
      include: [{ model: ServiceOrderItem, as: "items" }]
    });
    if (!os || os.commissionPaidAt) return;

    const tinha = os.commissionAmount !== null && os.commissionAmount !== undefined;

    // Reaberta ou sem técnico: a comissão descrevia um conserto concluído por
    // alguém; sem isso não descreve nada.
    if (os.status !== STATUS_QUE_GERA || !os.technicianId) {
      if (tinha) await os.update(SEM_COMISSAO);
      return;
    }

    let rate: number | null;
    let base: BaseDaComissao | null;
    if (os.commissionUserId === os.technicianId && os.commissionRate !== null) {
      // O % e a base estão congelados; só o valor acompanha o total.
      rate = Number(os.commissionRate);
      base = baseValida(os.commissionBase) || "servico";
    } else {
      const tecnico = await User.findOne({
        where: { id: os.technicianId, companyId },
        attributes: ["id", "technicianCommissionRate", "technicianCommissionBase"]
      });
      const regra = regraDoTecnico(tecnico, await configuracaoDaEmpresa(companyId));
      rate = regra?.rate ?? null;
      base = regra?.base ?? null;
    }

    if (rate === null || !base) {
      // Sem % configurado: nada é inventado, e o relatório conta à parte.
      if (tinha) await os.update(SEM_COMISSAO);
      return;
    }

    const valorBase = valorDaBase(os as any, base);
    await os.update({
      commissionUserId: os.technicianId,
      commissionRate: rate,
      commissionBase: base,
      commissionBaseValue: valorBase,
      commissionAmount: valorDaComissao(valorBase, rate),
      commissionAt: os.commissionAt || os.closedAt || new Date()
    });
  } catch (err) {
    logger.error(`[comissao-tecnico] O.S. ${serviceOrderId}: ${(err as Error).message}`);
  }
};

const conferirPeriodo = (de: unknown, ate: unknown) => {
  if (!ehDataCivil(de) || !ehDataCivil(ate)) {
    throw new AppError("Informe o período no formato AAAA-MM-DD.", 400);
  }
  if (String(de) > String(ate)) throw new AppError("O início vem depois do fim.", 400);
  return { de: String(de), ate: String(ate) };
};

const ordensDoPeriodo = (companyId: number, de: string, ate: string) =>
  ServiceOrder.findAll({
    where: {
      companyId,
      commissionAmount: { [Op.ne]: null } as any,
      commissionAt: { [Op.between]: [inicioDoDia(de), fimDoDia(ate)] } as any
    },
    attributes: [
      "id",
      "number",
      "customerName",
      "equipmentType",
      "brand",
      "model",
      "totalValue",
      "commissionUserId",
      "commissionRate",
      "commissionBase",
      "commissionBaseValue",
      "commissionAmount",
      "commissionAt",
      "commissionPaidAt",
      "commissionClosingId"
    ],
    include: [{ model: User, as: "commissionUser", attributes: ["id", "name"] }],
    order: [["commissionAt", "ASC"]]
  });

const n = (v: unknown) => Number(v) || 0;
const soma = (vs: number[]) => Math.round(vs.reduce((a, b) => a + b, 0) * 100) / 100;

export interface LinhaDoTecnico {
  userId: number | null;
  nome: string;
  quantidade: number;
  base: number;
  valor: number;
  pago: number;
  pendente: number;
  ordens: any[];
}

export const ListarComissoesService = async (
  companyId: number,
  deBruto: unknown,
  ateBruto: unknown
) => {
  const { de, ate } = conferirPeriodo(deBruto, ateBruto);
  const ordens = await ordensDoPeriodo(companyId, de, ate);

  const porTecnico = new Map<string, LinhaDoTecnico>();
  ordens.forEach(os => {
    const chave = String(os.commissionUserId ?? "sem");
    if (!porTecnico.has(chave)) {
      porTecnico.set(chave, {
        userId: os.commissionUserId,
        nome: os.commissionUser?.name || "Técnico removido",
        quantidade: 0,
        base: 0,
        valor: 0,
        pago: 0,
        pendente: 0,
        ordens: []
      });
    }
    const linha = porTecnico.get(chave)!;
    const valor = n(os.commissionAmount);
    linha.quantidade += 1;
    linha.base = soma([linha.base, n(os.commissionBaseValue)]);
    linha.valor = soma([linha.valor, valor]);
    if (os.commissionPaidAt) linha.pago = soma([linha.pago, valor]);
    else linha.pendente = soma([linha.pendente, valor]);
    linha.ordens.push({
      id: os.id,
      numero: os.number,
      cliente: os.customerName,
      equipamento: [os.equipmentType, os.brand, os.model].filter(Boolean).join(" · "),
      concluidaEm: os.commissionAt,
      totalOs: n(os.totalValue),
      baseTipo: os.commissionBase,
      baseValor: n(os.commissionBaseValue),
      percentual: n(os.commissionRate),
      valor,
      pagoEm: os.commissionPaidAt,
      fechamentoId: os.commissionClosingId
    });
  });

  const tecnicos = [...porTecnico.values()].sort((a, b) => b.valor - a.valor);

  // O que foi concluído no período e NÃO gerou comissão: sem técnico, ou
  // técnico sem % (nem o da empresa). Conta à parte para não sumir calado.
  const concluidasSem = await ServiceOrder.findAll({
    where: {
      companyId,
      status: STATUS_QUE_GERA,
      commissionAmount: null,
      closedAt: { [Op.between]: [inicioDoDia(de), fimDoDia(ate)] } as any
    },
    attributes: ["id", "technicianId"]
  });

  const fechamentos = await TechnicianCommissionClosing.findAll({
    where: {
      companyId,
      periodStart: { [Op.lte]: ate },
      periodEnd: { [Op.gte]: de }
    },
    order: [["createdAt", "DESC"]]
  });

  return {
    de,
    ate,
    tecnicos,
    totais: {
      quantidade: soma(tecnicos.map(t => t.quantidade)),
      base: soma(tecnicos.map(t => t.base)),
      valor: soma(tecnicos.map(t => t.valor)),
      pago: soma(tecnicos.map(t => t.pago)),
      pendente: soma(tecnicos.map(t => t.pendente))
    },
    semComissao: {
      semTecnico: concluidasSem.filter(o => !o.technicianId).length,
      semPercentual: concluidasSem.filter(o => o.technicianId).length
    },
    fechamentos
  };
};

/**
 * "Fechar semana": marca como paga a comissão em aberto do período e deixa
 * um registro por técnico. A gravação é condicional (`commissionPaidAt IS
 * NULL`): dois cliques não pagam duas vezes.
 */
export const FecharComissoesService = async (
  companyId: number,
  deBruto: unknown,
  ateBruto: unknown,
  closedBy: { id: number; name: string },
  userIds?: unknown
) => {
  const { de, ate } = conferirPeriodo(deBruto, ateBruto);
  const filtro = Array.isArray(userIds)
    ? userIds.map(Number).filter(i => Number.isInteger(i) && i > 0)
    : null;

  return sequelize.transaction(async transaction => {
    const abertas = await ServiceOrder.findAll({
      where: {
        companyId,
        commissionAmount: { [Op.ne]: null } as any,
        commissionPaidAt: null,
        commissionAt: { [Op.between]: [inicioDoDia(de), fimDoDia(ate)] } as any,
        ...(filtro ? { commissionUserId: filtro } : {})
      },
      attributes: ["id", "commissionUserId", "commissionAmount", "commissionBaseValue"],
      transaction,
      // FOR UPDATE não convive com o LEFT JOIN do usuário: os nomes vêm à parte.
      lock: transaction.LOCK.UPDATE
    });

    if (!abertas.length) {
      throw new AppError("Não há comissão em aberto neste período.", 400);
    }

    const ids = [...new Set(abertas.map(o => o.commissionUserId).filter(Boolean))];
    const usuarios = await User.findAll({
      where: { id: ids as number[] },
      attributes: ["id", "name"],
      transaction
    });
    const nomeDe = (id: number | null) =>
      usuarios.find(u => u.id === id)?.name || null;

    const grupos = new Map<string, ServiceOrder[]>();
    abertas.forEach(os => {
      const k = String(os.commissionUserId ?? "sem");
      if (!grupos.has(k)) grupos.set(k, []);
      grupos.get(k)!.push(os);
    });

    const agora = new Date();
    const criados = [];
    for (const lista of grupos.values()) {
      const primeiro = lista[0];
      const fechamento = await TechnicianCommissionClosing.create(
        {
          companyId,
          technicianId: primeiro.commissionUserId,
          technicianName: nomeDe(primeiro.commissionUserId),
          periodStart: de,
          periodEnd: ate,
          ordersCount: lista.length,
          baseTotal: soma(lista.map(o => n(o.commissionBaseValue))),
          total: soma(lista.map(o => n(o.commissionAmount))),
          closedByUserId: closedBy.id,
          closedByName: closedBy.name
        } as any,
        { transaction }
      );
      await ServiceOrder.update(
        { commissionPaidAt: agora, commissionClosingId: fechamento.id },
        {
          where: { id: lista.map(o => o.id), commissionPaidAt: null },
          transaction
        }
      );
      criados.push(fechamento);
    }
    return criados;
  });
};

/** Desfazer um fechamento: as O.S. voltam a "em aberto". */
export const DesfazerFechamentoService = async (companyId: number, closingId: number) => {
  return sequelize.transaction(async transaction => {
    const fechamento = await TechnicianCommissionClosing.findOne({
      where: { id: closingId, companyId },
      transaction
    });
    if (!fechamento) throw new AppError("Fechamento não encontrado.", 404);
    await ServiceOrder.update(
      { commissionPaidAt: null, commissionClosingId: null },
      { where: { companyId, commissionClosingId: fechamento.id }, transaction }
    );
    await fechamento.destroy({ transaction });
  });
};
