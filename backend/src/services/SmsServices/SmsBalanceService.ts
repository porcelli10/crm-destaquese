import { Op, literal } from "sequelize";

import AppError from "../../errors/AppError";
import SmsBalance from "../../models/SmsBalance";
import SmsTransaction from "../../models/SmsTransaction";
import { logger } from "../../utils/logger";

/**
 * O saldo de SMS da empresa. É aqui que mora o dinheiro, então tudo o que
 * mexe em segmento passa por este arquivo.
 *
 * ## A regra que sustenta o resto
 *
 * **O débito é condicional e atômico.** Um `UPDATE ... WHERE balance >= N`
 * devolvendo 0 linhas significa "não tinha saldo", e essa é a única forma
 * segura de decidir: ler o saldo, comparar em JavaScript e depois gravar
 * abriria a janela entre a leitura e a escrita — e o disparo de campanha é
 * justamente o lugar onde N workers rodam ao mesmo tempo sobre a mesma
 * empresa. O resultado seria saldo negativo, ou seja, SMS que a Destaque-se
 * pagou ao provedor e não recebeu do cliente.
 *
 * Pelo mesmo motivo o débito acontece **antes** do envio, com estorno se o
 * provedor recusar. Debitar depois perde dinheiro em toda falha de rede.
 */

export const obterOuCriarSaldo = async (
  companyId: number
): Promise<SmsBalance> => {
  const [saldo] = await SmsBalance.findOrCreate({
    where: { companyId },
    defaults: { companyId } as any
  });

  return saldo;
};

/**
 * Segmentos já gastos hoje, para o teto diário.
 *
 * Conta débitos menos estornos: um envio que falhou e foi estornado não pode
 * consumir a cota do dia, senão uma instabilidade do provedor derrubaria a
 * campanha inteira por "limite atingido".
 */
export const consumoDeHoje = async (companyId: number): Promise<number> => {
  const inicio = new Date();
  inicio.setHours(0, 0, 0, 0);

  const linhas = await SmsTransaction.findAll({
    where: {
      companyId,
      type: { [Op.in]: ["debit", "refund"] },
      createdAt: { [Op.gte]: inicio }
    },
    attributes: ["type", "segments"],
    raw: true
  });

  return linhas.reduce(
    (total, l: any) =>
      l.type === "debit" ? total + l.segments : total - l.segments,
    0
  );
};

interface ResultadoDebito {
  ok: boolean;
  motivo?: "sem_saldo" | "limite_diario" | "desligado";
  saldoDepois?: number;
}

/**
 * Tira segmentos do saldo. Devolve `ok: false` em vez de lançar quando o
 * problema é saldo ou teto: são situações esperadas no meio de uma campanha,
 * e cada contato precisa poder ser pulado sem derrubar o disparo inteiro.
 */
export const debitar = async ({
  companyId,
  segments,
  description,
  campaignId
}: {
  companyId: number;
  segments: number;
  description: string;
  campaignId?: number | null;
}): Promise<ResultadoDebito> => {
  if (segments <= 0) return { ok: true, saldoDepois: undefined };

  const saldo = await obterOuCriarSaldo(companyId);

  if (!saldo.enabled) {
    return { ok: false, motivo: "desligado" };
  }

  if (saldo.dailyLimit > 0) {
    const hoje = await consumoDeHoje(companyId);
    if (hoje + segments > saldo.dailyLimit) {
      return { ok: false, motivo: "limite_diario" };
    }
  }

  // O UPDATE condicional é a trava de verdade. Tudo acima é conveniência.
  const [, linhas] = await SmsBalance.update(
    { balance: literal(`balance - ${Number(segments)}`) as any },
    {
      where: {
        companyId,
        balance: { [Op.gte]: segments }
      }
    }
  );

  const afetadas = Array.isArray(linhas) ? linhas.length : Number(linhas || 0);

  if (!afetadas) {
    return { ok: false, motivo: "sem_saldo" };
  }

  await saldo.reload();

  await SmsTransaction.create({
    companyId,
    type: "debit",
    segments,
    balanceAfter: saldo.balance,
    description,
    campaignId: campaignId || null
  } as any);

  return { ok: true, saldoDepois: saldo.balance };
};

/**
 * Devolve segmentos ao saldo depois de o provedor recusar o envio.
 *
 * Sem estorno, uma instabilidade do provedor cobraria do cliente por
 * mensagem que não saiu — e ele não teria como perceber, porque o extrato
 * mostraria o débito e a campanha mostraria a falha em outro lugar.
 */
export const estornar = async ({
  companyId,
  segments,
  description,
  campaignId
}: {
  companyId: number;
  segments: number;
  description: string;
  campaignId?: number | null;
}): Promise<void> => {
  if (segments <= 0) return;

  await SmsBalance.update(
    { balance: literal(`balance + ${Number(segments)}`) as any },
    { where: { companyId } }
  );

  const saldo = await obterOuCriarSaldo(companyId);

  await SmsTransaction.create({
    companyId,
    type: "refund",
    segments,
    balanceAfter: saldo.balance,
    description,
    campaignId: campaignId || null
  } as any);

  logger.info(
    `[sms] estorno de ${segments} segmento(s) para a empresa ${companyId}: ${description}`
  );
};

/**
 * Entrada de crédito. Na etapa 1 quem chama é o super admin pelo painel;
 * na etapa 2 será o webhook do pagamento, sem mudar nada aqui.
 */
export const creditar = async ({
  companyId,
  segments,
  description,
  userId
}: {
  companyId: number;
  segments: number;
  description: string;
  userId?: number | null;
}): Promise<SmsBalance> => {
  if (segments <= 0) {
    throw new AppError("A quantidade de créditos precisa ser maior que zero.", 400);
  }

  await obterOuCriarSaldo(companyId);

  await SmsBalance.update(
    { balance: literal(`balance + ${Number(segments)}`) as any },
    { where: { companyId } }
  );

  const saldo = await obterOuCriarSaldo(companyId);
  await saldo.reload();

  await SmsTransaction.create({
    companyId,
    type: "credit",
    segments,
    balanceAfter: saldo.balance,
    description,
    userId: userId || null
  } as any);

  logger.info(
    `[sms] ${segments} segmento(s) creditados para a empresa ${companyId} (saldo ${saldo.balance})`
  );

  return saldo;
};
