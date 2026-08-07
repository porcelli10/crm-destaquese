import { Op } from "sequelize";

import SmsOptOut from "../../models/SmsOptOut";
import { logger } from "../../utils/logger";

/**
 * Quem pediu para não receber mais SMS.
 *
 * Conferido em TODO envio, sem exceção. A Anatel exige saída em envio
 * publicitário e a LGPD dá ao titular o direito de revogar o consentimento —
 * um descadastro prometido no rodapé da mensagem e não cumprido é pior do que
 * não oferecer, porque vira prova contra a operação.
 */

/**
 * Só dígitos. O mesmo número chega como "(11) 99999-9999", "+5511999999999" e
 * "5511999999999" dependendo de onde veio (importação de lista, digitação,
 * webhook), e comparar sem normalizar deixaria o descadastro passar batido
 * exatamente nos casos em que o cliente mais reclama.
 */
export const normalizar = (numero: string): string =>
  String(numero || "").replace(/\D/g, "");

/**
 * Está bloqueado para esta empresa?
 *
 * Verdadeiro tanto no descadastro daquele remetente quanto no bloqueio global
 * (`companyId` nulo), que é a trava da Destaque-se para proteger a conta
 * master antes de a operadora bloquear.
 */
export const estaBloqueado = async (
  numero: string,
  companyId: number
): Promise<boolean> => {
  const limpo = normalizar(numero);
  if (!limpo) return false;

  const achado = await SmsOptOut.findOne({
    where: {
      number: limpo,
      [Op.or]: [{ companyId }, { companyId: null }]
    },
    attributes: ["id"]
  });

  return Boolean(achado);
};

/**
 * Filtra uma lista inteira numa consulta só.
 *
 * Uma campanha tem milhares de contatos; perguntar um a um seriam milhares de
 * idas ao banco antes de a primeira mensagem sair.
 */
export const filtrarBloqueados = async (
  numeros: string[],
  companyId: number
): Promise<Set<string>> => {
  const limpos = numeros.map(normalizar).filter(Boolean);
  if (!limpos.length) return new Set();

  const achados = await SmsOptOut.findAll({
    where: {
      number: { [Op.in]: limpos },
      [Op.or]: [{ companyId }, { companyId: null }]
    },
    attributes: ["number"],
    raw: true
  });

  return new Set(achados.map((a: any) => a.number));
};

export const descadastrar = async ({
  numero,
  companyId,
  source = "manual",
  reason
}: {
  numero: string;
  /** nulo = bloqueio global (só a Destaque-se faz isso) */
  companyId: number | null;
  source?: string;
  reason?: string;
}): Promise<SmsOptOut> => {
  const limpo = normalizar(numero);

  const [registro] = await SmsOptOut.findOrCreate({
    where: { number: limpo, companyId },
    defaults: { number: limpo, companyId, source, reason } as any
  });

  logger.info(
    `[sms] ${limpo} descadastrado ${
      companyId ? `da empresa ${companyId}` : "GLOBALMENTE"
    } (origem: ${source})`
  );

  return registro;
};

export const recadastrar = async ({
  numero,
  companyId
}: {
  numero: string;
  companyId: number | null;
}): Promise<void> => {
  await SmsOptOut.destroy({
    where: { number: normalizar(numero), companyId }
  });
};
