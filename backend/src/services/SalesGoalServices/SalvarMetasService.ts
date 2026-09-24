import { Op } from "sequelize";
import sequelize from "../../database";
import AppError from "../../errors/AppError";
import User from "../../models/User";
import SalesGoal from "../../models/SalesGoal";
import { alvo, mesValido } from "../../helpers/metaDeVenda";

interface MetaRecebida {
  userId: unknown;
  valueTarget?: unknown;
  countTarget?: unknown;
  callsTarget?: unknown;
  schedulesTarget?: unknown;
}

/**
 * Grava as metas do mês. Só as linhas que vieram são tocadas — quem não veio
 * fica como estava. Os dois alvos NULOS apagam a linha: "sem meta" não
 * precisa ocupar lugar.
 *
 * Tudo é validado ANTES de escrever, numa transação: um valor digitado errado
 * na quinta linha não pode deixar as quatro primeiras gravadas e a pessoa
 * achando que nada salvou.
 */
const SalvarMetasService = async ({
  companyId,
  month,
  goals
}: {
  companyId: number;
  month: unknown;
  goals: unknown;
}): Promise<void> => {
  if (!mesValido(month)) throw new AppError("Mês inválido (use AAAA-MM).", 400);
  if (!Array.isArray(goals)) throw new AppError("Envie a lista de metas.", 400);

  const linhas = (goals as MetaRecebida[]).map(g => ({
    userId: Number(g?.userId),
    valueTarget: alvo(g?.valueTarget, false),
    countTarget: alvo(g?.countTarget, true),
    callsTarget: alvo(g?.callsTarget, true),
    schedulesTarget: alvo(g?.schedulesTarget, true)
  }));

  const erros: string[] = [];
  linhas.forEach((l, i) => {
    if (!Number.isInteger(l.userId) || l.userId <= 0) erros.push(`Linha ${i + 1}: vendedor inválido.`);
    if (l.valueTarget === undefined) erros.push(`Linha ${i + 1}: meta em R$ inválida.`);
    if (l.countTarget === undefined) erros.push(`Linha ${i + 1}: meta de vendas precisa ser um número inteiro.`);
    if (l.callsTarget === undefined) erros.push(`Linha ${i + 1}: meta de ligações precisa ser um número inteiro.`);
    if (l.schedulesTarget === undefined) erros.push(`Linha ${i + 1}: meta de agendamentos precisa ser um número inteiro.`);
  });
  if (erros.length) throw new AppError(erros.join(" "), 400);

  // O `companyId` entra na BUSCA: um id solto poria meta num usuário de
  // outro cliente do CRM.
  const ids = [...new Set(linhas.map(l => l.userId))];
  const daEmpresa = await User.findAll({
    where: { id: { [Op.in]: ids }, companyId },
    attributes: ["id"]
  });
  if (daEmpresa.length !== ids.length) {
    throw new AppError("Há vendedor que não é desta empresa.", 400);
  }

  await sequelize.transaction(async transaction => {
    for (const l of linhas) {
      const where = { companyId, userId: l.userId, month: month as string };
      if (
        l.valueTarget === null &&
        l.countTarget === null &&
        l.callsTarget === null &&
        l.schedulesTarget === null
      ) {
        await SalesGoal.destroy({ where, transaction });
        continue;
      }
      const existente = await SalesGoal.findOne({ where, transaction });
      if (existente) {
        await existente.update(
          {
            valueTarget: l.valueTarget,
            countTarget: l.countTarget,
            callsTarget: l.callsTarget,
            schedulesTarget: l.schedulesTarget
          },
          { transaction }
        );
      } else {
        await SalesGoal.create(
          {
            ...where,
            valueTarget: l.valueTarget,
            countTarget: l.countTarget,
            callsTarget: l.callsTarget,
            schedulesTarget: l.schedulesTarget
          } as any,
          { transaction }
        );
      }
    }
  });
};

export default SalvarMetasService;
