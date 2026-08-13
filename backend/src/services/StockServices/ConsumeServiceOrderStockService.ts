import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import StockMovement from "../../models/StockMovement";
import Setting from "../../models/Setting";
import Product from "../../models/Product";
import MoveStockService from "./MoveStockService";
import { logger } from "../../utils/logger";

/**
 * Chave em `Settings` com o status da O.S. que dá baixa no estoque.
 *
 * Vazio ou "off" desliga. O padrão é `aprovado`: é quando a oficina começa o
 * serviço e a peça sai fisicamente da prateleira. Em "concluído" o saldo
 * ficaria alto durante todo o conserto, e em "orçamento" cairia por causa de
 * um orçamento que o cliente ainda pode recusar.
 */
export const CHAVE_STATUS_BAIXA = "stockConsumeOnStatus";
const PADRAO = "aprovado";

export const statusQueDaBaixa = async (
  companyId: number
): Promise<string | null> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_STATUS_BAIXA }
  });

  const valor = setting?.value ?? PADRAO;

  if (!valor || valor === "off") return null;

  return valor;
};

interface Request {
  serviceOrder: ServiceOrder;
  companyId: number;
  status: string;
  userId?: number | null;
}

/**
 * Baixa no estoque as peças de uma O.S. que chegou ao status configurado.
 *
 * ## Três regras que evitam estrago
 *
 * 1. **Só itens com `productId`.** Item de texto livre é ignorado — é o que
 *    permite o recurso nascer ligado sem quebrar quem ainda não cadastrou
 *    produto nenhum. Hoje, em produção, TODOS os itens são texto livre.
 *
 * 2. **Uma vez por O.S.** A trava é o próprio razão: se já existe movimento
 *    com este `serviceOrderId`, não faz nada. Sem isso, mover o card para
 *    "aprovado", voltar e aprovar de novo baixaria a peça duas vezes — e
 *    estoque que some sozinho é o tipo de bug que ninguém liga ao Kanban.
 *
 * 3. **Nunca derruba a mudança de status.** É best-effort, como o aviso ao
 *    cliente: falha em baixar peça não pode impedir a oficina de tocar o
 *    serviço. Erros vão para o log.
 *
 * E o saldo PODE ficar negativo aqui (`permitirNegativo`), diferente do
 * movimento feito à mão. Recusar travaria o conserto por um cadastro
 * incompleto; o negativo é o sinal de que faltou dar entrada em alguma coisa,
 * e ele aparece na lista de estoque.
 */
const ConsumeServiceOrderStockService = async ({
  serviceOrder,
  companyId,
  status,
  userId
}: Request): Promise<void> => {
  try {
    const alvo = await statusQueDaBaixa(companyId);

    if (!alvo || alvo !== status) return;

    const jaBaixado = await StockMovement.findOne({
      where: { companyId, serviceOrderId: serviceOrder.id }
    });

    if (jaBaixado) {
      logger.info(
        `Estoque: O.S. ${serviceOrder.id} já teve baixa registrada; nada a fazer`
      );
      return;
    }

    const itens = await ServiceOrderItem.findAll({
      where: { serviceOrderId: serviceOrder.id },
      include: [{ model: Product }]
    });

    const comProduto = itens.filter(
      item => item.productId && item.product && item.product.type !== "servico"
    );

    if (!comProduto.length) return;

    for (const item of comProduto) {
      // eslint-disable-next-line no-await-in-loop
      const resultado = await MoveStockService({
        companyId,
        productId: item.productId,
        type: "saida",
        quantity: Number(item.quantity) || 0,
        reason: `O.S. ${serviceOrder.number}`,
        userId: userId || null,
        serviceOrderId: serviceOrder.id,
        permitirNegativo: true
      });

      if (!resultado.ok) {
        logger.warn(
          `Estoque: nao foi possivel baixar o produto ${item.productId} da O.S. ${serviceOrder.id} (${resultado.motivo})`
        );
      } else if (Number(resultado.saldoDepois) < 0) {
        logger.warn(
          `Estoque: produto ${item.productId} ficou NEGATIVO (${resultado.saldoDepois}) apos a O.S. ${serviceOrder.id} — falta dar entrada`
        );
      }
    }
  } catch (err: any) {
    // Best-effort: o status já mudou e não se desfaz por causa do estoque.
    logger.error(
      `Estoque: falha ao baixar pecas da O.S. ${serviceOrder?.id}: ${err.message}`
    );
  }
};

export default ConsumeServiceOrderStockService;
