import AppError from "../../errors/AppError";
import Whatsapp from "../../models/Whatsapp";
import Pipeline from "../../models/Pipeline";
import KanbanListService from "../TagServices/KanbanListService";
import {
  pipelineDaConexao,
  NOME_PADRAO_DA_RAIA
} from "../PipelineServices/ResolverPipelineService";

interface Request {
  whatsappId: number;
  /** funil pedido; ausente = o da conexão (senão o padrão da empresa) */
  pipelineId?: number;
}

export interface ColunasDoFunil {
  pipeline: { id: number; name: string } | null;
  /** nome da raia "Em aberto" deste funil (não é coluna/etiqueta) */
  defaultLane: string;
  columns: {
    id: number;
    name: string;
    color: string | null;
    position: number;
    /** coluna que segura o agente de IA pausado */
    holdsAgent: boolean;
    /** papel para os relatórios ('scheduled' | 'no_show' | 'closed' | 'lost' | 'other' | null) */
    papel: string | null;
  }[];
  /** todos os funis da empresa, para quem precisa escolher */
  pipelines: { id: number; name: string }[];
}

/**
 * As colunas de um funil, pela API externa (token da conexão).
 *
 * ## Por quê
 *
 * O erro nº 1 de configuração do agente de IA é digitar o nome da coluna
 * errado no painel ("Suporte " com espaço, "negociação" minúsculo). No CRM
 * antigo (DKW) nem isso dava para ler pela API — as colunas só apareciam
 * embutidas nos negócios que já tinham card. Aqui a lista é a do quadro, na
 * ordem do quadro, com a raia padrão nomeada, para o painel do agente poder
 * oferecer "puxar colunas do CRM" em vez de campo livre.
 */
const ListarColunasViaApiService = async ({
  whatsappId,
  pipelineId
}: Request): Promise<ColunasDoFunil> => {
  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("Não foi possível realizar a operação", 404);
  }
  const { companyId } = whatsapp;

  const pipelines = await Pipeline.findAll({
    where: { companyId },
    attributes: ["id", "name", "defaultLaneName"],
    order: [
      ["position", "ASC"],
      ["id", "ASC"]
    ]
  });

  let alvo: number | null = null;
  if (pipelineId) {
    if (!pipelines.some(p => p.id === Number(pipelineId))) {
      throw new AppError("Funil não encontrado", 404);
    }
    alvo = Number(pipelineId);
  } else {
    alvo = await pipelineDaConexao(companyId, whatsappId);
  }

  const funil = alvo ? pipelines.find(p => p.id === alvo) || null : null;
  const tags = alvo ? await KanbanListService({ companyId, pipelineId: alvo }) : [];

  return {
    pipeline: funil ? { id: funil.id, name: funil.name } : null,
    defaultLane: (funil && funil.defaultLaneName) || NOME_PADRAO_DA_RAIA,
    columns: tags.map(t => ({
      id: t.id,
      name: t.name,
      color: t.color || null,
      position: t.position ?? 0,
      holdsAgent: Boolean(t.manterAgentePausado),
      papel: (t as any).papel || null
    })),
    pipelines: pipelines.map(p => ({ id: p.id, name: p.name }))
  };
};

export default ListarColunasViaApiService;
