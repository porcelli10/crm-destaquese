import AppError from "../../errors/AppError";
import FiscalSetting from "../../models/FiscalSetting";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import { pendenciasDaNfse, subtotaisDaOs } from "../../helpers/tomadorDaNota";
import { paraTela } from "../FiscalServices/ConfiguracaoFiscalService";
import { notasDaOs } from "../FiscalServices/EmitirNfseService";

/**
 * O que falta para a NFS-e desta O.S. (Fase 2: só a conferência; não emite).
 *
 * Empresa SEM configuração fiscal responde `ativo: false` e mais nada: quase
 * nenhuma loja emite nota pelo CRM, e uma lista de pendências fiscais dentro
 * de toda O.S. seria ruído para elas.
 */
const PendenciasDaNfseService = async (id: number | string, companyId: number) => {
  const os = await ServiceOrder.findOne({
    where: { id, companyId },
    include: [{ model: ServiceOrderItem, as: "items" }]
  });
  if (!os) throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);

  const cfg = await FiscalSetting.findOne({ where: { companyId } });
  if (!cfg) return { ativo: false };

  const items = (os.items || []).map(i => ({
    type: i.type,
    quantity: Number(i.quantity),
    unitPrice: Number(i.unitPrice)
  }));

  return {
    ativo: true,
    ambiente: cfg.ambiente,
    permitirAtendentes: Boolean(cfg.permitirAtendentes),
    subtotais: subtotaisDaOs(items),
    ...pendenciasDaNfse(os.get({ plain: true }), items, paraTela(cfg).faltando),
    notas: await notasDaOs(os.id, companyId)
  };
};

export default PendenciasDaNfseService;
