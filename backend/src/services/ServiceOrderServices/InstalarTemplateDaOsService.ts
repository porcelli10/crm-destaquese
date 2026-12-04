import Whatsapp from "../../models/Whatsapp";
import { logger } from "../../utils/logger";
import { listOfficialTemplates } from "../WABAServices/whatsappOfficialApi";
import {
  CORPO_PADRAO,
  IDIOMA,
  NOME_SUGERIDO,
  VARIAVEIS_PADRAO
} from "../../helpers/templateDaOs";
import { ShowServiceOrderTemplateService } from "./ServiceOrderTemplateSettings";
import CriarTemplateDaOsService from "./CriarTemplateDaOsService";

/**
 * O template da O.S. (PDF no cabeçalho DOCUMENT) nasce com a conexão oficial
 * (2026-12-04), junto dos do Reagendamento e do `pronto_retirada`.
 *
 * É o mesmo caminho do botão "Criar o template da O.S." — corpo, variáveis e
 * PDF de exemplo padrão, e a configuração gravada já apontando para ele e
 * LIGADA: enquanto a Meta não aprova, o envio fora da janela cai no link
 * público, e no minuto em que aprovar passa a sair sozinho.
 *
 * Não mexe em nada que alguém já decidiu:
 * - empresa com template da O.S. configurado (nome gravado) é pulada — pode
 *   ser um modelo próprio, e trocar a configuração mudaria o envio dela;
 * - WABA que já tem um `ordem_de_servico` em pt_BR também é pulada: criar de
 *   novo dá "nome em uso", e apontar a configuração para ele afirmaria
 *   variáveis que ninguém conferiu.
 *
 * Nunca lança.
 */
export type ResultadoTemplateDaOs =
  | { acao: "criado"; nome: string; status: string }
  | { acao: "pulado"; motivo: string }
  | { acao: "falhou"; motivo: string };

const InstalarTemplateDaOsService = async (
  companyId: number,
  whatsappId: number
): Promise<ResultadoTemplateDaOs> => {
  try {
    const configurado = await ShowServiceOrderTemplateService(companyId);
    if (configurado?.name) {
      return {
        acao: "pulado",
        motivo: `empresa já tem o template "${configurado.name}" configurado`
      };
    }

    const whatsapp = await Whatsapp.findOne({
      where: { id: whatsappId, companyId }
    });
    if (!whatsapp || whatsapp.channel !== "official") {
      return { acao: "pulado", motivo: "conexão não é oficial" };
    }
    if ((whatsapp as any).somentePonte) {
      return { acao: "pulado", motivo: "conexão só ponte" };
    }
    if (!whatsapp.officialWabaId || !whatsapp.officialAccessToken) {
      return { acao: "pulado", motivo: "conexão sem WABA ou token" };
    }

    const existentes = await listOfficialTemplates(whatsapp);
    const jaExiste = (existentes || []).some(
      (t: any) => t?.name === NOME_SUGERIDO && t?.language === IDIOMA
    );
    if (jaExiste) {
      return {
        acao: "pulado",
        motivo: `a WABA já tem "${NOME_SUGERIDO}" em ${IDIOMA}`
      };
    }

    const criado = await CriarTemplateDaOsService({
      companyId,
      whatsappId,
      nome: NOME_SUGERIDO,
      corpo: CORPO_PADRAO,
      variaveis: VARIAVEIS_PADRAO
    });

    return { acao: "criado", nome: criado.nome, status: criado.status };
  } catch (err: any) {
    return {
      acao: "falhou",
      motivo: err?.message || String(err)
    };
  }
};

/** Para a criação da conexão: dispara e esquece. */
export const instalarTemplateDaOsSemEsperar = (
  companyId: number,
  whatsappId: number
): void => {
  InstalarTemplateDaOsService(companyId, whatsappId)
    .then(r =>
      logger.info(
        `[O.S.] template na conexão ${whatsappId} (empresa ${companyId}): ${JSON.stringify(r)}`
      )
    )
    .catch(err => logger.error(`[O.S.] template na conexão: ${err}`));
};

export default InstalarTemplateDaOsService;
