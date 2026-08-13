import ServiceOrder from "../../models/ServiceOrder";
import FinancialEntry from "../../models/FinancialEntry";
import Setting from "../../models/Setting";
import { logger } from "../../utils/logger";

/**
 * Chave em `Settings` com o status da O.S. que gera a conta a receber.
 *
 * Padrão `concluido`: o serviço acabou e o cliente deve. Em "aprovado" a loja
 * teria a receber por um conserto que ainda não fez; em "garantia", tarde
 * demais.
 */
export const CHAVE_STATUS_RECEBER = "financeReceivableOnStatus";
const PADRAO = "concluido";

export const statusQueGeraReceber = async (
  companyId: number
): Promise<string | null> => {
  const setting = await Setting.findOne({
    where: { companyId, key: CHAVE_STATUS_RECEBER }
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
 * Gera a conta a receber quando a O.S. chega no status configurado.
 *
 * ## Três guardas
 *
 * 1. **Uma por O.S.** — o índice único parcial em `serviceOrderId` garante no
 *    banco, e a checagem aqui evita o erro. Sem isso, mover o card de status
 *    para frente e para trás cobraria o cliente duas vezes.
 * 2. **Valor zero não vira cobrança.** O.S. sem orçamento fechado geraria uma
 *    conta a receber de R$ 0 que ninguém sabe o que é.
 * 3. **Best-effort.** Falha aqui não desfaz a mudança de status — igual ao
 *    aviso ao cliente e à baixa de estoque.
 *
 * O vencimento nasce no dia (à vista, que é como assistência técnica trabalha)
 * e fica editável na tela.
 */
const CreateReceivableFromServiceOrderService = async ({
  serviceOrder,
  companyId,
  status,
  userId
}: Request): Promise<void> => {
  try {
    const alvo = await statusQueGeraReceber(companyId);

    if (!alvo || alvo !== status) return;

    const total = Number(serviceOrder.totalValue) || 0;

    if (total <= 0) {
      logger.info(
        `Financeiro: O.S. ${serviceOrder.id} sem valor; nenhuma conta a receber gerada`
      );
      return;
    }

    const jaExiste = await FinancialEntry.findOne({
      where: { companyId, serviceOrderId: serviceOrder.id }
    });

    if (jaExiste) return;

    const hoje = new Date().toISOString().slice(0, 10);

    await FinancialEntry.create({
      companyId,
      type: "receita",
      description: `O.S. ${serviceOrder.number} — ${serviceOrder.customerName || "cliente"}`,
      category: "Serviços",
      amount: total,
      dueDate: hoje,
      // Nasce EM ABERTO mesmo quando a O.S. tem forma de pagamento: escolher
      // como vai pagar não é o mesmo que ter pago. Quem baixa é o caixa.
      paidAt: null,
      paymentMethod: serviceOrder.paymentMethod || null,
      serviceOrderId: serviceOrder.id,
      contactId: serviceOrder.contactId || null,
      userId: userId || null
    } as any);

    logger.info(
      `Financeiro: conta a receber criada para a O.S. ${serviceOrder.number} (R$ ${total})`
    );
  } catch (err: any) {
    logger.error(
      `Financeiro: falha ao gerar conta a receber da O.S. ${serviceOrder?.id}: ${err.message}`
    );
  }
};

export default CreateReceivableFromServiceOrderService;
