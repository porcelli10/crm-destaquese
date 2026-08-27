import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import Pipeline from "../../models/Pipeline";
import { garantirPipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import {
  acharModelo,
  nomeComparavel,
  ModeloDeKanban
} from "./kanbanTemplates";

interface Request {
  templateId: string;
  companyId: number;
  /** Em qual funil o modelo é aplicado. Ausente = o padrão da empresa. */
  pipelineId?: number | null;
}

export interface ResultadoDaAplicacao {
  template: { id: string; name: string };
  criadas: Tag[];
  puladas: string[];
}

/**
 * Aplica um modelo de pipeline ao quadro da empresa.
 *
 * A regra e ACRESCENTAR, nunca apagar:
 *
 * - Coluna cujo nome ja existe no quadro e PULADA. Aplicar o mesmo modelo duas
 *   vezes nao duplica nada, e quem ja tem meio pipeline montado completa o
 *   resto num clique.
 * - Nada e excluido. Apagar uma coluna faz os cards perderem a etapa em que
 *   estao, e isso nao tem volta — nao e efeito aceitavel para um botao que o
 *   usuario aperta para "ganhar tempo".
 *
 * A resposta diz o que foi criado E o que foi pulado, para a tela poder
 * relatar o que realmente aconteceu. Um "pronto!" depois de nao criar nada
 * seria mentira.
 */
const ApplyKanbanTemplateService = async ({
  templateId,
  companyId,
  pipelineId
}: Request): Promise<ResultadoDaAplicacao> => {
  const modelo: ModeloDeKanban | undefined = acharModelo(templateId);

  if (!modelo) {
    throw new AppError("ERR_KANBAN_TEMPLATE_NOT_FOUND", 404);
  }

  /*
   * O modelo é aplicado a UM funil.
   *
   * As colunas já existentes conferidas são as DAQUELE funil, não as da
   * empresa: com dois funis, comparar contra a empresa inteira faria o modelo
   * pular "Fechado" no funil novo porque o funil de vendas já tem uma — e o
   * quadro nasceria incompleto, sem dizer por quê.
   */
  /*
   * Funil escolhido é CONFERIDO contra a empresa; sem escolha, o padrão é
   * criado se ainda não existir — ver `garantirPipelinePadrao`. Sem a
   * conferência, um id de outra empresa criaria as colunas apontando para o
   * funil dela: elas não apareceriam em quadro nenhum, e o modelo diria que
   * aplicou.
   */
  let funil: number;

  if (pipelineId) {
    const escolhido = await Pipeline.findOne({
      where: { id: pipelineId, companyId }
    });
    if (!escolhido) throw new AppError("ERR_PIPELINE_NOT_FOUND", 404);
    funil = escolhido.id;
  } else {
    funil = (await garantirPipelinePadrao(companyId)).id;
  }

  const existentes = await Tag.findAll({
    where: { companyId, kanban: 1, pipelineId: funil },
    order: [
      ["position", "ASC"],
      ["id", "ASC"]
    ]
  });

  const jaNoQuadro = new Set(existentes.map(tag => nomeComparavel(tag.name)));

  /*
   * As colunas novas entram DEPOIS das que ja estao la, na ordem do modelo.
   *
   * O `position` precisa ser gravado na mao: o `Tag.position` tem default 0, e
   * quadros montados antes da reordenacao existir tem todas as colunas em 0
   * (a ordenacao cai no `id`). Sem isto, as colunas do modelo nasceriam todas
   * em 0 e se embaralhariam com as antigas.
   */
  const maiorPosicao = existentes.reduce(
    (maior, tag) => Math.max(maior, Number(tag.position) || 0),
    0
  );

  const criadas: Tag[] = [];
  const puladas: string[] = [];

  for (const coluna of modelo.columns) {
    if (jaNoQuadro.has(nomeComparavel(coluna.name))) {
      puladas.push(coluna.name);
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    const tag = await Tag.create({
      name: coluna.name,
      color: coluna.color,
      kanban: 1,
      companyId,
      pipelineId: funil,
      position: maiorPosicao + criadas.length + 1
    } as any);

    // Uma coluna criada agora conta para as proximas do mesmo modelo: um
    // modelo com "Fechado" duas vezes nao criaria duas.
    jaNoQuadro.add(nomeComparavel(coluna.name));
    criadas.push(tag);
  }

  return {
    template: { id: modelo.id, name: modelo.name },
    criadas,
    puladas
  };
};

export default ApplyKanbanTemplateService;
