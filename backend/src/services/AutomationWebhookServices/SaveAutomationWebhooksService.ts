import AppError from "../../errors/AppError";
import AutomationWebhook from "../../models/AutomationWebhook";
import Whatsapp from "../../models/Whatsapp";
import sequelize from "../../database";
import { MAXIMO_DE_WEBHOOKS } from "../../helpers/webhooksDeAutomacao";
import ListAutomationWebhooksService from "./ListAutomationWebhooksService";

export interface LinhaRecebida {
  url?: string;
  /** nulo/ausente = vale para todas as conexões */
  whatsappId?: number | string | null;
}

/**
 * Grava a lista inteira de webhooks da empresa, substituindo a anterior.
 *
 * **Substituir e não reconciliar linha a linha**: a tela manda o estado final,
 * e é a única coisa que ela sabe dizer. Reconciliar por id obrigaria a mandar
 * ids de volta e a tratar "sumiu da lista" como remoção — o mesmo trabalho, com
 * mais formas de errar. São no máximo cinco linhas.
 *
 * Tudo numa transação: sem ela, uma falha depois do `destroy` deixaria a
 * empresa **sem webhook nenhum** — o agente pararia de ser pausado e ninguém
 * ligaria uma coisa à outra.
 */
const SaveAutomationWebhooksService = async (
  companyId: number,
  linhas: LinhaRecebida[]
): Promise<AutomationWebhook[]> => {
  if (!Array.isArray(linhas)) {
    throw new AppError("Formato inválido: esperava uma lista de webhooks", 400);
  }

  if (linhas.length > MAXIMO_DE_WEBHOOKS) {
    throw new AppError(
      `No máximo ${MAXIMO_DE_WEBHOOKS} webhooks. Toda mensagem recebida vira ` +
        `uma requisição por endereço.`,
      400
    );
  }

  // As conexões da EMPRESA, buscadas no banco: sem isto um id solto amarraria
  // o webhook de um cliente à conexão de outro, e os eventos daquele número
  // passariam a vazar para o agente errado. Mesma régua do `companyId` na
  // busca do motivo de finalização.
  const conexoes = await Whatsapp.findAll({
    where: { companyId },
    attributes: ["id"]
  });
  const idsValidos = new Set(conexoes.map(c => c.id));

  const vistos = new Set<string>();
  const paraGravar = linhas.map((linha, i) => {
    const url = String(linha?.url ?? "").trim();

    if (!/^https?:\/\//i.test(url)) {
      throw new AppError(
        `A linha ${i + 1} não é um endereço válido: precisa começar com ` +
          `http:// ou https://`,
        400
      );
    }

    const bruto = linha?.whatsappId;
    const whatsappId =
      bruto === null || bruto === undefined || bruto === "" ? null : Number(bruto);

    if (whatsappId !== null && !idsValidos.has(whatsappId)) {
      throw new AppError(
        `A linha ${i + 1} aponta para uma conexão que não é desta empresa`,
        400
      );
    }

    // O mesmo endereço na mesma conexão duas vezes faria o agente responder
    // duas vezes à mesma mensagem do cliente.
    const chave = `${whatsappId ?? "todas"}|${url}`;
    if (vistos.has(chave)) {
      throw new AppError(
        `O endereço da linha ${i + 1} já está na lista para a mesma conexão`,
        400
      );
    }
    vistos.add(chave);

    return { companyId, whatsappId, url };
  });

  await sequelize.transaction(async transaction => {
    await AutomationWebhook.destroy({ where: { companyId }, transaction });
    if (paraGravar.length) {
      await AutomationWebhook.bulkCreate(paraGravar as any, { transaction });
    }
  });

  return ListAutomationWebhooksService(companyId);
};

export default SaveAutomationWebhooksService;
