import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import User from "../../models/User";
import { isValidStatus, osTemDataDeSaidaObrigatoria } from "./serviceOrderStatus";
import { resolverSituacao } from "./situacoesDaOs";
import NotifyServiceOrderStatusService from "./NotifyServiceOrderStatusService";
import agendarAgendaDaPrevisao, { retratoDaOs } from "./AgendaDaPrevisaoService";
import { ShowLembretesService, diaDaPrevisao, ehDiaUtilCivil } from "./lembretesDaOs";
import { lerFotosDoReparo, mesclarFotosDoReparo } from "./entregaDaOs";
import { aplicarTomador, comoObjeto, guardarTomadorNoContato } from "./tomadorDaOs";
import ContatoDaOsPeloTelefoneService from "./ContatoDaOsPeloTelefoneService";
import { normalizarTipoDeOs, paraBooleano } from "./tipoDaOs";
import ConsumeServiceOrderStockService from "../StockServices/ConsumeServiceOrderStockService";
import CreateReceivableFromServiceOrderService from "../FinancialServices/CreateReceivableFromServiceOrderService";
import LancarVendaDaOsService, {
  AjustarVendaDaOsService,
  STATUS_QUE_VIRA_VENDA
} from "./LancarVendaDaOsService";
import MoverCardDaOsConcluidaService, {
  planejarCardDaOsConcluida
} from "./MoverCardDaOsConcluidaService";
import { RegistrarComissaoDoTecnicoService } from "./ComissaoDoTecnicoService";
import {
  ServiceOrderItemData,
  WRITABLE_FIELDS,
  calculateTotal,
  toNumber,
  toDateOrNull,
  toIntOrNull,
  reloadServiceOrder,
  emitServiceOrder,
  appendStatusHistory
} from "./helpers";

interface Request {
  id: string | number;
  companyId: number;
  userId?: number;
  items?: ServiceOrderItemData[];
  [key: string]: any;
}

// Os mesmos campos graváveis da criação, mais o revínculo com contato/ticket.
// Tudo que não estiver aqui (number, companyId, totalValue, statusHistory...)
// é ignorado de propósito.
const EDITABLE_FIELDS = [...WRITABLE_FIELDS, "contactId", "ticketId"];

const UpdateServiceOrderService = async ({
  id,
  companyId,
  userId,
  items,
  ...data
}: Request): Promise<ServiceOrder> => {
  const serviceOrder = await ServiceOrder.findOne({
    where: { id, companyId },
    include: [{ model: ServiceOrderItem, as: "items" }]
  });

  if (!serviceOrder) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  if (data.status && !isValidStatus(data.status)) {
    throw new AppError("ERR_INVALID_SERVICE_ORDER_STATUS");
  }

  const payload: any = {};
  EDITABLE_FIELDS.forEach(field => {
    if (data[field] !== undefined) {
      payload[field] = data[field];
    }
  });

  if (payload.discount !== undefined) {
    payload.discount = toNumber(payload.discount);
  }
  if (payload.warrantyDays !== undefined) {
    payload.warrantyDays = Math.trunc(toNumber(payload.warrantyDays));
  }
  if (payload.installments !== undefined) {
    payload.installments = toIntOrNull(payload.installments);
  }
  if (payload.deliveryForecast !== undefined) {
    payload.deliveryForecast = toDateOrNull(payload.deliveryForecast);
  }
  if (payload.closedAt !== undefined) {
    payload.closedAt = toDateOrNull(payload.closedAt);
  }
  if (payload.retiradoEm !== undefined) {
    payload.retiradoEm = toDateOrNull(payload.retiradoEm);
    // Entrega conferida: com a opção ligada, marcar a retirada só pelo
    // "Registrar entrega" (que confere acessórios e a 2ª pessoa). Igual ao que
    // já está gravado não conta — o modal reenvia o campo a cada salvar.
    const mesmo =
      (payload.retiradoEm?.getTime?.() ?? null) ===
      (serviceOrder.retiradoEm ? new Date(serviceOrder.retiradoEm).getTime() : null);
    if (!mesmo && payload.retiradoEm && !serviceOrder.retiradoEm) {
      const { equipe } = await ShowLembretesService(companyId);
      if (equipe.exigirConferenciaNaEntrega) {
        throw new AppError("Use \"Registrar entrega\" para entregar: a loja exige a conferência dos acessórios.", 400);
      }
    }
  }
  if (payload.fotosManutencao !== undefined) {
    payload.fotosManutencao = JSON.stringify(
      mesclarFotosDoReparo(lerFotosDoReparo(serviceOrder.fotosManutencao), lerFotosDoReparo(payload.fotosManutencao))
    );
  }
  // Ausente não mexe no gravado (o PUT de status do quadro não manda o tipo).
  if (payload.kind !== undefined) {
    payload.kind = normalizarTipoDeOs(payload.kind);
  }
  if (payload.filmApplied !== undefined) {
    payload.filmApplied = paraBooleano(payload.filmApplied);
  }

  /*
   * Situação da empresa (2026-12-03): escolher uma põe a O.S. na etapa a que
   * ela equivale; mudar só o status (o quadro, o seletor de etapa fixa) tira
   * a situação. O `status` continua sendo o que manda em todo o resto.
   */
  const situacao = await resolverSituacao(companyId, data.situationId);
  if (situacao) {
    payload.situationId = situacao.situationId;
    if (situacao.status) payload.status = situacao.status;
  } else if (payload.status !== undefined && payload.status !== serviceOrder.status) {
    payload.situationId = null;
  }
  const situacaoMudou =
    payload.situationId !== undefined &&
    (payload.situationId || null) !== (serviceOrder.situationId || null);

  const statusChanged =
    payload.status !== undefined && payload.status !== serviceOrder.status;

  /*
   * Prazo obrigatório ao aprovar (régua da O.S., "Alertas da equipe"): a data
   * marcada na agenda de serviços vira o prazo, e o alerta de véspera depende
   * dela. Desligado por padrão; só pesa na TROCA para "aprovado".
   */
  if (statusChanged && payload.status === "aprovado") {
    const { equipe } = await ShowLembretesService(companyId);
    if (equipe.exigirPrazoAoAprovar) {
      const previsao =
        payload.deliveryForecast !== undefined ? payload.deliveryForecast : serviceOrder.deliveryForecast;
      const dia = diaDaPrevisao(previsao);
      if (!dia) {
        throw new AppError("Para aprovar, informe a previsão de entrega (o dia combinado com o cliente).", 400);
      }
      if (!ehDiaUtilCivil(dia)) {
        throw new AppError("A previsão de entrega cai no fim de semana. Escolha um dia útil (segunda a sexta).", 400);
      }
    }
  }

  if (statusChanged || situacaoMudou) {
    const user = userId ? await User.findByPk(userId) : null;

    payload.statusHistory = appendStatusHistory(serviceOrder.statusHistory, {
      status: payload.status !== undefined ? payload.status : serviceOrder.status,
      userId,
      userName: user?.name,
      situacao: situacao?.nome || null
    });
  }

  if (statusChanged) {

    // A régua de lembretes conta as casas DO STATUS: mudou, recomeça do zero
    // (e quem saiu de "concluído" deixa de estar abandonado).
    payload.lembretesEnviados = 0;
    payload.ultimoLembreteEm = null;
    if (serviceOrder.status === "concluido") payload.abandonadoEm = null;

    // Carimba as datas do fluxo na primeira vez que o status é atingido.
    if (payload.status === "aprovado" && !serviceOrder.approvedAt) {
      payload.approvedAt = new Date();
    }
  }

  /*
   * O.S. concluída (ou em garantia, que vem depois) NUNCA fica sem data de
   * saída. O formulário manda `closedAt: null` com o campo vazio, e a régua
   * antiga (`payload.closedAt === undefined`) lia isso como "informaram a
   * data": a O.S. ficava sem data e sumia da Margem, que corta por `closedAt`
   * (Oficial TI, 8 O.S. / R$ 1.970 em nov/2026). Apagar o campo de uma O.S.
   * já concluída também não apaga mais a data: mantém a que estava.
   */
  const statusFinal = payload.status !== undefined ? payload.status : serviceOrder.status;
  const dataDeSaidaFinal =
    payload.closedAt !== undefined ? payload.closedAt : serviceOrder.closedAt;
  if (osTemDataDeSaidaObrigatoria(statusFinal) && !dataDeSaidaFinal) {
    payload.closedAt = serviceOrder.closedAt || new Date();
  }

  // Itens só são tocados quando vêm no payload: um PATCH de status não pode
  // apagar o orçamento.
  if (items !== undefined) {
    await ServiceOrderItem.destroy({ where: { serviceOrderId: serviceOrder.id } });

    if (items.length) {
      await ServiceOrderItem.bulkCreate(
        items.map(item => ({
          serviceOrderId: serviceOrder.id,
          productId: item.productId || null,
          description: item.description,
          type: item.type || "servico",
          quantity: toNumber(item.quantity) || 1,
          unitPrice: toNumber(item.unitPrice)
        })) as any
      );
    }
  }

  // O total sempre reflete os itens atuais + o desconto atual, venham eles do
  // payload ou do que já estava gravado.
  const effectiveItems =
    items !== undefined
      ? items
      : (serviceOrder.items || []).map(item => ({
          description: item.description,
          quantity: item.quantity,
          unitPrice: item.unitPrice
        }));

  const effectiveDiscount =
    payload.discount !== undefined ? payload.discount : serviceOrder.discount;

  payload.totalValue = calculateTotal(effectiveItems, effectiveDiscount);

  /*
   * O.S. sem contato ganha o vínculo pelo telefone que ficou (ou acabou de
   * ficar) gravado — o mesmo que a criação faz. Só quando NÃO há contato: um
   * contato escolhido pela pessoa, ou herdado do atendimento, nunca é trocado
   * por causa de um telefone corrigido. Um `contactId` explícito no payload
   * (inclusive nulo, para desvincular) continua valendo como veio.
   */
  const contatoFinal =
    payload.contactId !== undefined ? payload.contactId : serviceOrder.contactId;
  const telefoneFinal =
    payload.customerPhone !== undefined
      ? payload.customerPhone
      : serviceOrder.customerPhone;
  if (!contatoFinal && payload.contactId === undefined && telefoneFinal) {
    const achado = await ContatoDaOsPeloTelefoneService(telefoneFinal, companyId);
    if (achado) payload.contactId = achado;
  }

  aplicarTomador(payload, comoObjeto(serviceOrder));

  const totalAntes = Number(serviceOrder.totalValue) || 0;
  // Retrato ANTES do update: o `update` muda a própria instância.
  const antesDaAgenda = retratoDaOs(serviceOrder);
  await serviceOrder.update(payload);

  const updated = await reloadServiceOrder(serviceOrder.id);

  await guardarTomadorNoContato(updated.contactId, companyId, comoObjeto(updated));

  emitServiceOrder(companyId, "update", updated);

  /*
   * Previsão de entrega na agenda Google (opcional por empresa). SEM await de
   * propósito: roda em segundo plano, não segura a resposta e nunca lança —
   * Google fora do ar não pode impedir de salvar a O.S.
   */
  void agendarAgendaDaPrevisao({
    companyId,
    serviceOrderId: updated.id,
    antes: antesDaAgenda
  });

  // Aviso automático ao cliente (o serviço decide se aquele status avisa).
  // Depois do emit para o painel não ficar esperando o WhatsApp responder.
  if (statusChanged) {
    await NotifyServiceOrderStatusService({
      serviceOrder: updated,
      companyId,
      status: payload.status
    });

    // Baixa das peças no estoque, se este for o status configurado. Também
    // best-effort: falha em baixar peça não desfaz a mudança de status.
    await ConsumeServiceOrderStockService({
      serviceOrder: updated,
      companyId,
      status: payload.status,
      userId
    });

    // Conta a receber. Idem: best-effort.
    await CreateReceivableFromServiceOrderService({
      serviceOrder: updated,
      companyId,
      status: payload.status,
      userId
    });

    /*
     * O.S. concluída leva o card para "Serviço finalizado" (2026-11-23) e vira
     * venda nele.
     *
     * O plano é calculado ANTES de lançar a venda, e a ordem é o ponto: a
     * venda decide entre SOMAR e SUBSTITUIR o valor olhando se o card já está
     * numa coluna de fechamento — e "Serviço finalizado" é uma. Movido antes,
     * o orçamento lançado no card seria somado ao total da O.S.
     *
     * Com plano, a venda NÃO move para "Fechado": o card fica em "Serviço
     * finalizado", que já conta como venda pela régua comum. Sem plano (funil
     * sem a coluna, card já em "Fechado"), tudo segue como antes.
     */
    const plano =
      payload.status === STATUS_QUE_VIRA_VENDA
        ? await planejarCardDaOsConcluida(updated, companyId).catch(() => null)
        : null;

    // Valor no card. Idem: nunca lança.
    await LancarVendaDaOsService({
      serviceOrder: updated,
      companyId,
      status: payload.status,
      userId,
      moverParaFechamento: !plano
    });

    // A coluna, sem disparar a automação "ao entrar" dela: quem avisa o
    // cliente é o aviso de status da própria O.S. (acima).
    if (plano) {
      await MoverCardDaOsConcluidaService({
        serviceOrder: updated,
        companyId,
        status: payload.status,
        userId,
        plano
      });
    }
  }

  // O.S. já concluída teve o total mudado: o card do lead acompanha. (Quem
  // está sendo concluída agora já entrou acima, com o total novo.)
  if (
    !statusChanged &&
    updated.status === "concluido" &&
    Number(updated.totalValue || 0) !== totalAntes
  ) {
    await AjustarVendaDaOsService({ serviceOrder: updated, companyId, userId });
  }

  /*
   * Comissão do técnico (2026-11-25): grava na conclusão, acompanha o total e
   * o técnico enquanto não for paga, e sai se a O.S. for reaberta. Nunca lança.
   * Roda também quando o status não mudou: trocar o técnico ou corrigir um
   * item de uma O.S. já concluída refaz a conta.
   */
  if (statusChanged || updated.status === "concluido") {
    await RegistrarComissaoDoTecnicoService(updated.id, companyId);
  }

  return updated;
};

export default UpdateServiceOrderService;
