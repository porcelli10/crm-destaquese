import * as Yup from "yup";

import AppError from "../../errors/AppError";
import Tag from "../../models/Tag";
import { garantirPipelinePadrao } from "../PipelineServices/ResolverPipelineService";
import { ehEtiquetaDeSuporte } from "../../helpers/etiquetaDeSuporte";
import { papelPadraoPeloNome } from "../../helpers/papelDaColuna";

interface Request {
  name: string;
  color: string;
  kanban: number;
  companyId: number;
  /** Em qual funil a COLUNA entra. Ignorado em etiqueta comum. */
  pipelineId?: number | null;
  /**
   * Etiqueta que desliga o agente de IA (ver EtiquetaQuePausaAgenteService).
   * Só vale para etiqueta comum: coluna nova nasce destravada, sempre.
   */
  manterAgentePausado?: boolean | string | number;
}

const CreateService = async ({
  name,
  color = "#A4CCCC",
  kanban: kanbanPedido = 0,
  companyId,
  pipelineId,
  manterAgentePausado
}: Request): Promise<Tag> => {
  const schema = Yup.object().shape({
    name: Yup.string().required().min(3)
  });

  // "Suporte" é a fila da aba Suporte, nunca uma coluna do Kanban (decisão de
  // 2026-10-17). Quem pedir coluna com esse nome ganha a etiqueta comum.
  const kanban = ehEtiquetaDeSuporte(name) ? 0 : kanbanPedido;

  try {
    await schema.validate({ name });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  /*
   * Coluna de Kanban PRECISA de funil — sem ele ela não aparece em quadro
   * nenhum, e quem acabou de criá-la concluiria que a gravação falhou. Sem
   * escolha explícita entra no funil padrão, que é onde a pessoa estava
   * olhando quando clicou.
   *
   * Etiqueta comum de contato não pertence a quadro nenhum e fica com nulo.
   */
  const funil =
    Number(kanban) === 1
      ? pipelineId || (await garantirPipelinePadrao(companyId)).id
      : null;

  /*
   * O funil entra na BUSCA, não só nos valores padrão.
   *
   * Sem ele, `findOrCreate` procurava por nome+cor em toda a empresa e
   * devolvia a coluna de OUTRO funil — sem criar nada, e sem erro. Era isso
   * que fazia "criei uma coluna no funil Roleta e ela apareceu no Principal":
   * ela não tinha aparecido em lugar nenhum, o que voltou foi a coluna
   * homônima que já existia no quadro padrão.
   *
   * Dois funis PRECISAM poder ter colunas com o mesmo nome: "Fechado",
   * "Suporte" e "Perdido" são etapas de qualquer pipeline, e obrigar nomes
   * distintos entre quadros é uma regra que ninguém adivinharia — o modelo de
   * pipeline (`ApplyKanbanTemplateService`) já escopa por funil desde sempre,
   * e era só esta criação avulsa que discordava.
   */
  const [tag] = await Tag.findOrCreate({
    where: { name, color, companyId, kanban, pipelineId: funil },
    defaults: {
      name,
      color,
      companyId,
      kanban,
      pipelineId: funil,
      // "Fechado" e "Serviço finalizado" nascem como coluna de fechamento.
      ...(Number(kanban) === 1 && papelPadraoPeloNome(name) ? { papel: papelPadraoPeloNome(name) } : {})
    } as any
  });

  const pausa =
    manterAgentePausado === true ||
    manterAgentePausado === 1 ||
    manterAgentePausado === "true" ||
    manterAgentePausado === "1";
  if (Number(kanban) !== 1 && pausa && !tag.manterAgentePausado) {
    await tag.update({ manterAgentePausado: true });
  }

  await tag.reload();

  return tag;
};

export default CreateService;
