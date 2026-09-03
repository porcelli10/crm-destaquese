import AppError from "../../errors/AppError";
import sequelize from "../../database";
import TicketDistributionRule from "../../models/TicketDistributionRule";
import User from "../../models/User";
import {
  MAXIMO_DE_ALVOS,
  PESO_MAXIMO,
  PESO_MINIMO,
  composicaoMudou
} from "../../helpers/distribuicaoPorPeso";
import ListarDistribuicaoService, {
  LinhaDoRateio
} from "./ListarDistribuicaoService";

export interface LinhaRecebida {
  userId?: number | string;
  weight?: number | string;
  active?: boolean;
}

/**
 * Grava a régua inteira da empresa, substituindo a anterior.
 *
 * **Substituir e não reconciliar linha a linha**: a tela sabe dizer o estado
 * final, e é só isso que ela sabe dizer. Reconciliar por id obrigaria a mandar
 * ids de volta e a tratar "sumiu da lista" como remoção — o mesmo trabalho,
 * com mais formas de errar. Mesma decisão do `SaveAutomationWebhooksService` e
 * da régua de cobrança.
 *
 * **Valida TUDO antes de apagar qualquer coisa**, e dentro de uma transação:
 * um peso digitado errado na terceira linha não pode deixar a empresa com a
 * régua vazia — e régua vazia com o interruptor ligado é pior do que
 * desligada, porque nada é distribuído e nada diz por quê.
 *
 * **Todos os erros voltam de uma vez.** Devolvendo o primeiro, a pessoa salva
 * quatro vezes para achar os quatro.
 */
const SalvarDistribuicaoService = async (
  companyId: number,
  linhas: LinhaRecebida[]
): Promise<LinhaDoRateio[]> => {
  if (!Array.isArray(linhas)) {
    throw new AppError(
      "Formato inválido: esperava uma lista de atendentes",
      400
    );
  }

  if (linhas.length > MAXIMO_DE_ALVOS) {
    throw new AppError(
      `No máximo ${MAXIMO_DE_ALVOS} atendentes no rateio.`,
      400
    );
  }

  /*
   * Os usuários da EMPRESA, buscados no banco.
   *
   * Sem isto um id solto poria no rateio alguém de outro cliente do CRM — e
   * essa pessoa passaria a receber os atendimentos desta empresa, com o nome
   * do contato junto. É a mesma régua do `companyId` na busca do motivo de
   * finalização e do contato da cobrança: entra na CONSULTA, nunca num `if`
   * depois dela.
   */
  const usuarios = await User.findAll({
    where: { companyId },
    attributes: ["id", "name"]
  });
  const nomePorId = new Map(usuarios.map(u => [u.id, u.name]));

  const erros: string[] = [];
  const vistos = new Set<number>();
  const paraGravar: {
    companyId: number;
    userId: number;
    weight: number;
    active: boolean;
  }[] = [];

  linhas.forEach((linha, i) => {
    const userId = Number(linha?.userId);
    const peso = Number(linha?.weight);

    if (!Number.isInteger(userId) || userId <= 0) {
      erros.push(`Linha ${i + 1}: escolha um atendente.`);
      return;
    }

    if (!nomePorId.has(userId)) {
      erros.push(`Linha ${i + 1}: esse usuário não é desta empresa.`);
      return;
    }

    // A mesma pessoa duas vezes lhe daria duas cotas, e o percentual mostrado
    // na tela mentiria. O índice único é a trava final; aqui a frase explica.
    if (vistos.has(userId)) {
      erros.push(
        `Linha ${i + 1}: ${nomePorId.get(userId)} já está na lista.`
      );
      return;
    }
    vistos.add(userId);

    if (
      !Number.isInteger(peso) ||
      peso < PESO_MINIMO ||
      peso > PESO_MAXIMO
    ) {
      erros.push(
        `Linha ${i + 1}: o peso precisa ser um número inteiro entre ` +
          `${PESO_MINIMO} e ${PESO_MAXIMO}.`
      );
      return;
    }

    paraGravar.push({
      companyId,
      userId,
      weight: peso,
      active: linha?.active !== false
    });
  });

  if (erros.length) {
    throw new AppError(erros.join(" "), 400);
  }

  /*
   * Régua com gente, mas ninguém ATIVO, é recusada.
   *
   * Ela é indistinguível de régua vazia para o sorteio: não há a quem dar, e o
   * atendimento nasce sem dono. A diferença é que na tela ela PARECE
   * configurada — as linhas estão lá, com os pesos. Quem desativa o último
   * precisa ver isso agora, e não descobrir pelo relatório vazio.
   *
   * Lista vazia continua valendo: é assim que se desliga o rateio sem perder o
   * interruptor.
   */
  if (paraGravar.length && !paraGravar.some(l => l.active)) {
    throw new AppError(
      "Pelo menos um atendente precisa estar ativo — ou apague a lista para " +
        "desligar o rateio.",
      400
    );
  }

  const antes = await TicketDistributionRule.findAll({
    where: { companyId },
    attributes: [
      "userId",
      "weight",
      "active",
      // `assignedCount` e `lastAssignedAt` entram na leitura porque são
      // PRESERVADOS quando a composição não muda — sem eles aqui, salvar sem
      // mexer em nada zeraria o rateio em silêncio.
      "assignedCount",
      "lastAssignedAt"
    ]
  });

  /*
   * Os contadores só são zerados quando a COMPOSIÇÃO muda.
   *
   * Zerar sempre puniria quem abriu a tela e saiu sem mudar nada — e o
   * contador é o que mantém a proporção correta entre uma gravação e outra.
   * Não zerar nunca abre o buraco oposto e pior: quem entra numa régua velha
   * tem contador zero contra as centenas dos veteranos, e recebe TODOS os
   * leads até alcançá-los. Ver `composicaoMudou`.
   */
  const zerar = composicaoMudou(
    antes.map(l => ({
      userId: l.userId,
      weight: l.weight,
      active: l.active
    })),
    paraGravar.map(l => ({
      userId: l.userId,
      weight: l.weight,
      active: l.active
    }))
  );

  const contagemAnterior = new Map(
    antes.map(l => [l.userId, l] as const)
  );

  await sequelize.transaction(async transaction => {
    await TicketDistributionRule.destroy({
      where: { companyId },
      transaction
    });

    if (paraGravar.length) {
      await TicketDistributionRule.bulkCreate(
        paraGravar.map(l => ({
          ...l,
          assignedCount: zerar
            ? 0
            : (contagemAnterior.get(l.userId) as any)?.assignedCount ?? 0,
          lastAssignedAt: zerar
            ? null
            : (contagemAnterior.get(l.userId) as any)?.lastAssignedAt ?? null
        })) as any,
        { transaction }
      );
    }
  });

  return ListarDistribuicaoService(companyId);
};

export default SalvarDistribuicaoService;
