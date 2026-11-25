import ServiceOrder from "../../models/ServiceOrder";
import FinancialEntry from "../../models/FinancialEntry";
import Setting from "../../models/Setting";
import { logger } from "../../utils/logger";
import { diaCivil } from "../../helpers/periodoDoRelatorio";

/**
 * O dia do recebimento é o da DATA DE SAÍDA da O.S. (a entrega, quando o
 * cliente paga), no calendário do Brasil. Sem ela, hoje. Antes era sempre
 * `new Date().toISOString()` — o dia em UTC: O.S. concluída depois das 21h
 * caía no dia seguinte, e a que nasce concluída com a data de saída digitada
 * (balcão registrando serviço já entregue) entrava no dia do cadastro.
 */
export const diaDoRecebimento = (closedAt?: Date | string | null): string => {
  const instante = closedAt ? new Date(closedAt).getTime() : NaN;
  return diaCivil(Number.isFinite(instante) ? instante : Date.now());
};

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
 * Lanca o recebimento no Caixa quando a O.S. chega no status configurado.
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
 * O lancamento nasce com vencimento e pagamento no MESMO dia — a venda de
 * balcao e a vista. Os dois campos continuam editaveis na tela.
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

    if (jaExiste) {
      /*
       * Já há lançamento para esta O.S. — não criamos outro, senão o cliente
       * seria cobrado duas vezes por mover o status para frente e para trás.
       *
       * Mas se ele está EM ABERTO e a O.S. acabou de chegar no status que
       * significa "recebido", a intenção é clara: dar baixa. Foi o que faltou
       * quando a regra mudou (2026-08-13) — os lançamentos criados pela regra
       * antiga ficaram em aberto, e reconcluir a O.S. não fazia nada, em
       * silêncio, porque este `return` era mudo.
       *
       * NÃO mexemos no valor, só na baixa. O total pode ter sido ajustado à
       * mão no Caixa depois, e sobrescrever isso apagaria uma correção
       * deliberada de alguém.
       */
      if (!jaExiste.paidAt) {
        await jaExiste.update({
          paidAt: diaCivil(Date.now()),
          ...(jaExiste.paymentMethod
            ? {}
            : { paymentMethod: serviceOrder.paymentMethod || null })
        });

        logger.info(
          `Financeiro: O.S. ${serviceOrder.number} ja tinha lancamento em aberto; baixa registrada (R$ ${jaExiste.amount})`
        );
        return;
      }

      // Já estava pago: nada a fazer, mas o log evita o "nao aconteceu nada e
      // ninguem sabe por que" que motivou esta correção.
      logger.info(
        `Financeiro: O.S. ${serviceOrder.number} ja tinha lancamento pago; nada a fazer`
      );
      return;
    }

    const hoje = diaDoRecebimento(serviceOrder.closedAt);

    await FinancialEntry.create({
      companyId,
      type: "receita",
      description: `O.S. ${serviceOrder.number} — ${serviceOrder.customerName || "cliente"}`,
      category: "Serviços",
      amount: total,
      dueDate: hoje,
      /*
       * Nasce JÁ RECEBIDO (decisão do Fabio, 2026-08-13).
       *
       * No balcão de assistência o cliente retira e paga no mesmo ato, então
       * obrigar alguém a abrir o Caixa e dar baixa em toda O.S. concluída
       * seria trabalho repetido — e, na prática, esquecido: o dinheiro entrava
       * e o Caixa continuava mostrando "a receber".
       *
       * A RESSALVA, para quem for mexer aqui: o texto padrão do aviso de
       * "concluído" diz "o serviço foi finalizado, você já pode vir fazer a
       * retirada" — ou seja, no fluxo escrito o cliente ainda NÃO veio. Numa
       * loja onde o aparelho fica dias esperando retirada, isto conta dinheiro
       * antes de ele entrar.
       *
       * A correção é de um clique: o botão de desfazer baixa, na tela do
       * Caixa, devolve o lançamento para "em aberto" sem apagar nada. E quem
       * quiser o comportamento antigo para a loja inteira pode apontar
       * `financeReceivableOnStatus` para outro status.
       */
      paidAt: hoje,
      paymentMethod: serviceOrder.paymentMethod || null,
      serviceOrderId: serviceOrder.id,
      contactId: serviceOrder.contactId || null,
      userId: userId || null
    } as any);

    logger.info(
      `Financeiro: recebimento da O.S. ${serviceOrder.number} lancado (R$ ${total})`
    );
  } catch (err: any) {
    logger.error(
      `Financeiro: falha ao gerar conta a receber da O.S. ${serviceOrder?.id}: ${err.message}`
    );
  }
};

export default CreateReceivableFromServiceOrderService;
