import Whatsapp from "../../models/Whatsapp";
import Setting from "../../models/Setting";
import AppError from "../../errors/AppError";
import { logger } from "../../utils/logger";
import {
  listOfficialTemplates,
  getPricingAnalytics
} from "../WABAServices/whatsappOfficialApi";
import {
  CategoriaDeTemplate,
  chaveDaCategoria,
  rotuloDaCategoria,
  montarEstimativa,
  tarifaDoPricingAnalytics,
  Estimativa
} from "../../helpers/custoDaCampanha";

/**
 * O custo estimado de um disparo de campanha na Meta, para o popup de
 * confirmação antes de agendar.
 *
 * A contagem de contatos vem da tela (é o mesmo `total` que o bloco de público
 * já mostra logo acima — garante que o popup bate com o número na tela). Aqui
 * se resolve o PREÇO: a categoria do template escolhido, a tarifa configurada
 * em Opções e a tarifa que a Meta cobrou de verdade.
 *
 * As partes que falam com a Meta são best-effort: um `pricing_analytics` que
 * falha ou um template que não lista não derrubam a estimativa — ela degrada
 * para o preço configurado, ou para "só a contagem" se nem isso houver. O popup
 * nunca deixa de abrir por causa disto; disparo travado por uma consulta de
 * preço seria pior do que estimativa ausente.
 */

interface Request {
  companyId: number;
  whatsappId: number;
  templateName: string;
  contatos: number;
}

export interface CustoDaCampanha extends Estimativa {
  categoriaRotulo: string | null;
  moeda: string;
}

/** A chave de Setting (por empresa) onde mora a tarifa de cada categoria. */
const CHAVE_DA_TARIFA: Record<CategoriaDeTemplate, string> = {
  marketing: "campaignRateMarketing",
  utility: "campaignRateUtility",
  authentication: "campaignRateAuthentication"
};

// 90 dias para a conta que dispara esporádico ainda ter uma tarifa real da
// Meta; a MONTHLY sobre essa janela devolve alguns baldes que o parser soma.
const DIAS_DE_HISTORICO = 90;

const lerTarifaConfigurada = async (
  companyId: number,
  categoria: CategoriaDeTemplate
): Promise<number | null> => {
  const s = await Setting.findOne({
    where: { companyId, key: CHAVE_DA_TARIFA[categoria] }
  });
  if (!s || s.value == null || s.value === "") return null;
  // Aceita vírgula decimal (o admin digita "0,0625"); só positivo vale.
  const v = Number(String(s.value).replace(",", "."));
  return Number.isFinite(v) && v > 0 ? v : null;
};

const EstimarCustoDaCampanhaService = async ({
  companyId,
  whatsappId,
  templateName,
  contatos
}: Request): Promise<CustoDaCampanha> => {
  // A conexão é conferida contra a EMPRESA do token, nunca o que o corpo mandou:
  // sem isso, um id solto estimaria em cima da conta de outro cliente do CRM.
  const whatsapp = await Whatsapp.findOne({
    where: { id: whatsappId, companyId }
  });
  if (!whatsapp) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  const contatosLimpo = Math.max(0, Math.floor(Number(contatos) || 0));

  // A categoria do template é a CHAVE do preço. Quem a tem é a Meta, não a tela
  // (o modal lista os templates no componente do canal). Lê-la aqui é o mesmo
  // lugar que consulta a tarifa — uma fonte só.
  let categoria: CategoriaDeTemplate | null = null;
  try {
    const templates = await listOfficialTemplates(whatsapp);
    const t = (templates || []).find(
      (x: any) => String(x?.name) === String(templateName)
    );
    categoria = chaveDaCategoria(t?.category);
  } catch (err) {
    logger.warn(
      `[custo-campanha] falha ao ler a categoria do template ${templateName} da conexão ${whatsappId}: ${err}`
    );
  }

  // Sem categoria não há como precificar — devolve só a contagem, honestamente.
  if (!categoria) {
    return {
      contatos: contatosLimpo,
      categoria: "marketing",
      categoriaRotulo: null,
      tarifa: null,
      custo: null,
      fonte: "indisponivel",
      tarifaConfigurada: null,
      tarifaReal: null,
      divergiu: false,
      moeda: "BRL"
    };
  }

  const tarifaConfigurada = await lerTarifaConfigurada(companyId, categoria);

  // A tarifa que a Meta cobrou, para conferir a configurada. Best-effort.
  let tarifaReal: number | null = null;
  let moeda = "BRL";
  try {
    const fim = Math.floor(Date.now() / 1000);
    const inicio = fim - DIAS_DE_HISTORICO * 24 * 60 * 60;
    const resposta = await getPricingAnalytics(whatsapp, {
      start: inicio,
      end: fim
    });
    const r = tarifaDoPricingAnalytics(resposta, categoria);
    tarifaReal = r.tarifa;
    if (r.moeda) moeda = r.moeda;
  } catch (err) {
    logger.warn(
      `[custo-campanha] pricing_analytics falhou para a conexão ${whatsappId}: ${err}`
    );
  }

  const estimativa = montarEstimativa({
    contatos: contatosLimpo,
    categoria,
    tarifaConfigurada,
    tarifaReal
  });

  return {
    ...estimativa,
    categoriaRotulo: rotuloDaCategoria(categoria),
    moeda
  };
};

export default EstimarCustoDaCampanhaService;
