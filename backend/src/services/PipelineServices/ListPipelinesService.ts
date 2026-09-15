import Pipeline from "../../models/Pipeline";
import Tag from "../../models/Tag";

/**
 * Os funis da empresa, com a contagem de colunas de cada um.
 *
 * A contagem sai daqui e não de um `include` de colunas: o seletor do quadro
 * mostra só o nome, e trazer as 111 colunas da base para desenhar uma lista de
 * dois itens seria peso sem uso. Quem precisa das colunas pede o quadro.
 */
const ListPipelinesService = async (companyId: number) => {
  const pipelines = await Pipeline.findAll({
    where: { companyId },
    order: [
      ["position", "ASC"],
      ["id", "ASC"]
    ]
  });

  const colunas = await Tag.findAll({
    where: { companyId, kanban: 1 },
    attributes: ["id", "pipelineId"],
    raw: true
  });

  return pipelines.map((p, indice) => ({
    id: p.id,
    name: p.name,
    position: p.position,
    closedTagId: p.closedTagId,
    // A raia "Em aberto" deste funil; nulo = o padrão da tela.
    defaultLaneName: p.defaultLaneName ?? null,
    defaultLaneColor: p.defaultLaneColor ?? null,
    columns: colunas.filter(c => c.pipelineId === p.id).length,
    // Quem é o padrão vai calculado, e não guardado: a tela precisa dizer
    // "é para cá que vai quem não escolheu", e derivar da ordem impede o
    // estado de discordar de si mesmo.
    isDefault: indice === 0
  }));
};

export default ListPipelinesService;
