import AppError from "../../errors/AppError";
import Pipeline from "../../models/Pipeline";
import Tag from "../../models/Tag";
import Ticket from "../../models/Ticket";

/**
 * Apagar um funil, e só quando ele está VAZIO.
 *
 * A FK é `SET NULL` nas três pontas (coluna, atendimento, conexão), então
 * apagar um funil com colunas não destruiria nada — mas deixaria colunas de
 * Kanban sem quadro nenhum: elas sumiriam da tela continuando penduradas nos
 * cards, e o card apareceria sem etapa sem ninguém ter movido nada. Um estado
 * que não dá para explicar depois é pior do que uma recusa com o motivo na
 * tela.
 *
 * Quem quer mesmo desmontar o funil apaga as colunas primeiro — e ali a tela
 * já avisa o que acontece com os cards.
 */
const DeletePipelineService = async (
  id: number,
  companyId: number
): Promise<void> => {
  const pipeline = await Pipeline.findOne({ where: { id, companyId } });
  if (!pipeline) throw new AppError("ERR_PIPELINE_NOT_FOUND", 404);

  const colunas = await Tag.count({ where: { companyId, pipelineId: id } });
  if (colunas > 0) throw new AppError("ERR_PIPELINE_HAS_COLUMNS");

  // O ÚLTIMO funil não sai enquanto houver card apontando para funil nenhum:
  // sem padrão, `pipelineDoTicket` devolve null e o quadro fica vazio para
  // todo mundo — inclusive para os cards que nunca souberam de pipeline.
  const restantes = await Pipeline.count({ where: { companyId } });
  if (restantes <= 1) {
    const cards = await Ticket.count({
      where: { companyId, pipelineId: null }
    });
    if (cards > 0) throw new AppError("ERR_PIPELINE_LAST_ONE");
  }

  await pipeline.destroy();
};

export default DeletePipelineService;
