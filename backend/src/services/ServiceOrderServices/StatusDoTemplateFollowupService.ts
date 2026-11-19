import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { CANAIS_COM_TEMPLATE } from "../TemplateServices/EnviarTemplatePeloCanal";
import { listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import { listIaSolutionTemplates } from "../IaSolutionServices/iaSolutionApi";
import {
  StatusDoTemplateNaMeta,
  situacaoDoTemplateNaMeta
} from "../../helpers/templateDaOs";
import { FollowupPosVendaConfig } from "./followupPosVenda";

/**
 * Em que pé está o template do follow-up pós-venda na Meta.
 *
 * É o gêmeo do `StatusDoTemplateDaOsService`, com uma diferença: passa
 * `exigeDocumento = false`. O follow-up é texto puro, então aprovado SEM header
 * de documento é "aprovado" (para a O.S., que carrega o PDF, seria
 * "sem_documento"). Nunca lança; varre todas as conexões com template.
 */
const StatusDoTemplateFollowupService = async (
  companyId: number,
  config: FollowupPosVendaConfig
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
      // eslint-disable-next-line no-await-in-loop
      const templates =
        conexao.channel === "iasolution"
          ? await listIaSolutionTemplates(conexao)
          : await listOfficialTemplates(conexao);

      const status = situacaoDoTemplateNaMeta(
        templates,
        nome,
        config.languageCode,
        false
      );

      if (status.situacao !== "nao_existe") return status;
      melhor = status;
    }

    return melhor || { situacao: "nao_existe", nome };
  } catch (err: any) {
    logger.warn(
      `[O.S. follow-up] não deu para consultar o status do template "${nome}" na Meta (empresa ${companyId}): ${err?.message}`
    );
    return { situacao: "desconhecido", nome };
  }
};

export default StatusDoTemplateFollowupService;
