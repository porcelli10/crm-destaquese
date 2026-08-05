import Setting from "../models/Setting";

/** Chave em Settings com o id da coluna de fechamento (uma por empresa). */
export const KANBAN_CLOSED_TAG_SETTING = "kanbanClosedTagId";

/**
 * Id da coluna de fechamento da empresa, ou null se não configurada.
 *
 * Mora num helper, e não no serviço que a usa, porque quem pergunta está dos
 * dois lados do fluxo (gravar o valor e devolver a venda à Meta) — importar um
 * do outro fecharia um ciclo, e em CommonJS um ciclo entrega `undefined`
 * silenciosamente no lugar da constante.
 */
export const getClosedTagId = async (
  companyId: number
): Promise<number | null> => {
  const setting = await Setting.findOne({
    where: { companyId, key: KANBAN_CLOSED_TAG_SETTING }
  });

  const id = Number(setting?.value);
  return id > 0 ? id : null;
};
