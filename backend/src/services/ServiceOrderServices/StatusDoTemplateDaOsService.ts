import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import { listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import { listIaSolutionTemplates } from "../IaSolutionServices/iaSolutionApi";
import {
  StatusDoTemplateNaMeta,
  situacaoDoTemplateNaMeta
} from "../../helpers/templateDaOs";
import { ServiceOrderTemplateConfig } from "./serviceOrderTemplate";

/**
 * Pergunta à Meta em que pé está o template configurado para a O.S.
 *
 * A configuração guarda só o NOME; se ele existe, se foi aprovado ou se está na
 * fila de revisão só a WABA sabe. Sem esta consulta a tela e o diálogo de envio
 * ficam com a frase genérica do `132001` — "não existe ou não está aprovado" —
 * que manda quem acabou de criar o template criar de novo.
 *
 * **Nunca lança.** Roda no caminho do envio (depois de uma recusa) e ao abrir a
 * tela de Avisos: uma instabilidade da Graph não pode virar erro em cima do
 * erro. Sem resposta, `desconhecido` — e a tela cai no comportamento de antes.
 *
 * Varre TODAS as conexões com template da empresa, e não só a mais recente:
 * o template é da WABA, e na Ritech (duas conexões) ele pode estar numa e não
 * na outra. Encontrado em qualquer uma, vale.
 */
const StatusDoTemplateDaOsService = async (
  companyId: number,
  config: ServiceOrderTemplateConfig
): Promise<StatusDoTemplateNaMeta> => {
  const nome = String(config?.name ?? "").trim();

  if (!nome) return { situacao: "nao_existe", nome };

  try {
    const conexoes = await Whatsapp.findAll({
      where: { companyId, channel: CANAIS_COM_TEMPLATE },
      order: [["updatedAt", "DESC"]]
    });

    if (!conexoes.length) return { situacao: "desconhecido", nome };

    let melhor: StatusDoTemplateNaMeta | null = null;

    for (const conexao of conexoes) {
      const templates =
        conexao.channel === "iasolution"
          ? await listIaSolutionTemplates(conexao)
          : await listOfficialTemplates(conexao);

      const status = situacaoDoTemplateNaMeta(
        templates,
        nome,
        config.languageCode
      );

      if (status.situacao !== "nao_existe") return status;
      melhor = status;
    }

    return melhor || { situacao: "nao_existe", nome };
  } catch (err: any) {
    logger.warn(
      `[O.S.] não deu para consultar o status do template "${nome}" na Meta (empresa ${companyId}): ${err?.message}`
    );
    return { situacao: "desconhecido", nome };
  }
};

export default StatusDoTemplateDaOsService;
