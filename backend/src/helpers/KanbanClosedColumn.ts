import Pipeline from "../models/Pipeline";
import Ticket from "../models/Ticket";
import { pipelineDoTicket } from "../services/PipelineServices/ResolverPipelineService";

/**
 * Chave antiga em `Settings`, uma coluna de fechamento por EMPRESA.
 *
 * Não é mais lida: a escolha virou `Pipelines.closedTagId`, porque com dois
 * funis o "Fechado" do funil de vendas não é o "Serviço finalizado" da
 * assistência. A constante fica exportada porque a tela antiga de
 * configurações ainda grava nela — e apagar a chave do banco tiraria a rede de
 * segurança de um rollback deste deploy.
 */
export const KANBAN_CLOSED_TAG_SETTING = "kanbanClosedTagId";

/**
 * Id da coluna de fechamento do FUNIL onde o card está, ou null.
 *
 * Mora num helper, e não no serviço que a usa, porque quem pergunta está dos
 * dois lados do fluxo (gravar o valor, e devolver a venda à Meta e ao Google)
 * — importar um do outro fecharia um ciclo, e em CommonJS um ciclo entrega
 * `undefined` silenciosamente no lugar da constante.
 *
 * Recebe o TICKET e não a empresa: a coluna de fechamento agora é do funil, e
 * qual funil vale depende do card. Quem passasse só a empresa teria de
 * escolher um funil por conta própria — e escolheria errado na metade dos
 * casos assim que houvesse dois.
 */
export const getClosedTagId = async (
  companyId: number,
  ticket: Pick<Ticket, "pipelineId"> | null | undefined
): Promise<number | null> => {
  const funil = await pipelineDoTicket(companyId, ticket?.pipelineId);
  if (!funil) return null;

  const pipeline = await Pipeline.findOne({
    where: { id: funil, companyId },
    attributes: ["id", "closedTagId"]
  });

  const id = Number(pipeline?.closedTagId);
  return id > 0 ? id : null;
};
