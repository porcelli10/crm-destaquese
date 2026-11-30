import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import User from "../../models/User";
import { appendStatusHistory, emitServiceOrder, reloadServiceOrder } from "./helpers";
import { ShowLembretesService } from "./lembretesDaOs";
import { acessoriosDaOs, problemasDaEntrega } from "./entregaDaOs";

interface Request {
  id: number | string;
  companyId: number;
  userId: number;
  /** Acessórios marcados no checklist da entrega. */
  acessorios?: unknown;
  /** Quem fez a segunda conferência. */
  conferidoPorId?: number | string | null;
}

/**
 * Registra a entrega da O.S. ao cliente (botão "Registrar entrega", na O.S. e
 * no Bipar). Grava `retiradoEm` — o que para os lembretes de retirada —, o
 * checklist de acessórios e o conferente. As regras moram em `entregaDaOs`.
 *
 * O histórico de status ganha a linha "entregue" (não é um status: a O.S.
 * continua concluída; a Margem, a comissão e o Caixa seguem lendo `concluido`).
 */
const RegistrarEntregaService = async ({
  id,
  companyId,
  userId,
  acessorios,
  conferidoPorId
}: Request): Promise<ServiceOrder> => {
  const os = await ServiceOrder.findOne({ where: { id, companyId } });
  if (!os) throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);

  const { equipe } = await ShowLembretesService(companyId);
  const lista = acessoriosDaOs(os.accessories);
  const marcados = Array.isArray(acessorios) ? acessorios.map(a => String(a ?? "").trim()).filter(Boolean) : [];
  const conferente = conferidoPorId ? Number(conferidoPorId) : null;
  const daEmpresa = conferente
    ? !!(await User.findOne({ where: { id: conferente, companyId }, attributes: ["id"] }))
    : true;

  const problemas = problemasDaEntrega({
    status: os.status,
    jaRetirado: !!os.retiradoEm,
    acessorios: lista,
    marcados,
    conferidoPorId: conferente,
    usuarioId: userId,
    conferenteDaEmpresa: daEmpresa,
    exigirConferencia: equipe.exigirConferenciaNaEntrega
  });
  if (problemas.length) throw new AppError(problemas.join(" "), 400);

  const agora = new Date();
  const user = await User.findByPk(userId, { attributes: ["id", "name"] });
  await os.update({
    retiradoEm: agora,
    conferidoPorId: conferente,
    conferidoEm: conferente ? agora : null,
    entregaAcessorios: JSON.stringify({ lista, marcados }),
    statusHistory: appendStatusHistory(os.statusHistory, {
      status: "entregue",
      userId,
      userName: user?.name
    })
  });

  const atualizada = await reloadServiceOrder(os.id);
  emitServiceOrder(companyId, "update", atualizada);
  return atualizada;
};

export default RegistrarEntregaService;
