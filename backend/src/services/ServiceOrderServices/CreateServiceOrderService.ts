import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import Contact from "../../models/Contact";
import Ticket from "../../models/Ticket";
import User from "../../models/User";
import { isValidStatus, osTemDataDeSaidaObrigatoria } from "./serviceOrderStatus";
import { resolverSituacao } from "./situacoesDaOs";
import { gerarToken } from "./PublicServiceOrderService";
import ContatoDaOsPeloTelefoneService from "./ContatoDaOsPeloTelefoneService";
import { normalizarTipoDeOs, paraBooleano } from "./tipoDaOs";
import CreateReceivableFromServiceOrderService from "../FinancialServices/CreateReceivableFromServiceOrderService";
import agendarAgendaDaPrevisao from "./AgendaDaPrevisaoService";
import {
  aplicarTomador,
  comoObjeto,
  guardarTomadorNoContato,
  preencherDoContato
} from "./tomadorDaOs";
import {
  ServiceOrderItemData,
  calculateTotal,
  pickWritable,
  toNumber,
  toDateOrNull,
  toIntOrNull,
  reloadServiceOrder,
  emitServiceOrder,
  appendStatusHistory
} from "./helpers";

interface Request {
  companyId: number;
  userId?: number;
  ticketId?: number;
  contactId?: number;
  status?: string;
  customerName?: string;
  customerPhone?: string;
  customerDocument?: string;
  address?: string;
  equipmentType?: string;
  brand?: string;
  model?: string;
  serialNumber?: string;
  accessories?: string;
  condition?: string;
  devicePassword?: string;
  reportedIssue?: string;
  diagnosis?: string;
  solution?: string;
  internalNotes?: string;
  discount?: number | string;
  paymentMethod?: string;
  installments?: number | string;
  warrantyDays?: number | string;
  deliveryForecast?: string | Date;
  closedAt?: string | Date;
  items?: ServiceOrderItemData[];
  /** "assistencia" (padrão) | "pelicula". Valor desconhecido vira "assistencia". */
  kind?: string;
  filmApplied?: boolean | string;
  filmType?: string;
  /**
   * Quem abriu, quando não é um usuário — a automação do Kanban. Vai para o
   * histórico de status no lugar do nome da pessoa; sem isto a primeira
   * linha da O.S. ficaria em branco.
   */
  openedByName?: string;
}

// O número é sequencial por empresa e existe índice único (companyId, number).
// Em vez de travar a tabela, tentamos MAX+1 e reagimos à violação de unicidade
// — duas O.S. abertas no mesmo instante são raras e o retry resolve.
const MAX_ATTEMPTS = 5;

const nextNumber = async (companyId: number): Promise<number> => {
  const last = await ServiceOrder.findOne({
    where: { companyId },
    order: [["number", "DESC"]],
    attributes: ["number"]
  });

  return (last?.number || 0) + 1;
};

const CreateServiceOrderService = async ({
  companyId,
  userId,
  ticketId,
  contactId,
  items = [],
  openedByName,
  ...data
}: Request): Promise<ServiceOrder> => {
  if (data.status && !isValidStatus(data.status)) {
    throw new AppError("ERR_INVALID_SERVICE_ORDER_STATUS");
  }

  let resolvedContactId = contactId;
  let contatoDoTomador: Contact | null | undefined = null;
  let { customerName, customerPhone } = data;

  // Abrindo a partir de um atendimento: puxa cliente e telefone do ticket.
  if (ticketId) {
    const ticket = await Ticket.findOne({
      where: { id: ticketId, companyId },
      include: [{ model: Contact, as: "contact" }]
    });

    if (!ticket) {
      throw new AppError("ERR_NO_TICKET_FOUND", 404);
    }

    resolvedContactId = resolvedContactId || ticket.contactId;
    contatoDoTomador = ticket.contact;
    customerName = customerName || ticket.contact?.name;
    customerPhone = customerPhone || ticket.contact?.number;
  } else if (resolvedContactId) {
    const contact = await Contact.findOne({
      where: { id: resolvedContactId, companyId }
    });

    if (!contact) {
      throw new AppError("ERR_NO_CONTACT_FOUND", 404);
    }

    contatoDoTomador = contact;
    customerName = customerName || contact.name;
    customerPhone = customerPhone || contact.number;
  }

  if (!customerName) {
    throw new AppError("ERR_SERVICE_ORDER_NO_CUSTOMER");
  }

  // Balcão: nome e telefone digitados, sem contato escolhido. Se o telefone
  // é de um contato que JÁ existe, a O.S. nasce amarrada — é o vínculo que o
  // chip da lista e o painel da conversa leem. Nunca cria contato.
  if (!resolvedContactId && customerPhone) {
    resolvedContactId =
      (await ContatoDaOsPeloTelefoneService(customerPhone, companyId)) ||
      undefined;
  }

  // Tomador da NFS-e: o que não veio digitado sai do contato (CPF/CNPJ,
  // e-mail, endereço), e os campos são normalizados antes de gravar.
  if (resolvedContactId && !contatoDoTomador) {
    contatoDoTomador = await Contact.findOne({
      where: { id: resolvedContactId, companyId }
    });
  }
  preencherDoContato(data as any, contatoDoTomador);
  aplicarTomador(data as any);

  data.kind = normalizarTipoDeOs(data.kind);
  data.filmApplied = paraBooleano(data.filmApplied);

  const user = userId ? await User.findByPk(userId) : null;
  // Situação da empresa: a O.S. nasce na etapa a que ela equivale.
  const situacao = await resolverSituacao(companyId, (data as any).situationId);
  const status = situacao?.status || data.status || "aberto";

  let serviceOrder: ServiceOrder;

  for (let attempt = 1; ; attempt += 1) {
    try {
      // eslint-disable-next-line no-await-in-loop
      serviceOrder = await ServiceOrder.create({
        ...pickWritable(data),
        number: await nextNumber(companyId),
        companyId,
        userId: userId || null,
        ticketId: ticketId || null,
        contactId: resolvedContactId || null,
        status,
        situationId: situacao?.situationId || null,
        customerName,
        customerPhone,
        discount: toNumber(data.discount),
        installments: toIntOrNull(data.installments),
        warrantyDays: Math.trunc(toNumber(data.warrantyDays)),
        deliveryForecast: toDateOrNull(data.deliveryForecast),
        totalValue: calculateTotal(items, data.discount),
        openedAt: new Date(),
        // Link publico de acompanhamento: nasce com a O.S., senao a mensagem
        // automatica do primeiro status sairia sem ele.
        publicToken: gerarToken(),
        approvedAt: status === "aprovado" ? new Date() : null,
        // Data de saída (entrega ao cliente): aceita o que foi digitado; sem ela,
        // carimba sozinha quando a O.S. já nasce concluída.
        closedAt: toDateOrNull(data.closedAt) || (osTemDataDeSaidaObrigatoria(status) ? new Date() : null),
        statusHistory: appendStatusHistory(null, {
          status,
          userId,
          userName: user?.name || openedByName,
          situacao: situacao?.nome || null
        })
      } as any);
      break;
    } catch (err: any) {
      const isDuplicate =
        err?.name === "SequelizeUniqueConstraintError" &&
        String(err?.parent?.constraint || "").includes(
          "service_orders_company_number"
        );

      if (!isDuplicate || attempt >= MAX_ATTEMPTS) {
        throw err;
      }
    }
  }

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

  const created = await reloadServiceOrder(serviceOrder.id);

  await guardarTomadorNoContato(created.contactId, companyId, comoObjeto(created));

  emitServiceOrder(companyId, "create", created);

  // Previsão de entrega na agenda Google (opcional por empresa). Sem await:
  // segundo plano, nunca lança. Ver AgendaDaPrevisaoService.
  void agendarAgendaDaPrevisao({ companyId, serviceOrderId: created.id });

  /*
   * O.S. que JÁ NASCE no status que gera a conta a receber (o balcão
   * registrando um serviço já feito e entregue, direto como "concluído")
   * também entra no Caixa. Antes só a MUDANÇA de status lançava, no
   * UpdateServiceOrderService, e a O.S. criada concluída ficava fora do
   * Caixa (Oficial TI nº 74, 75, 77, 78, 99; Jacell 32 O.S.). O serviço
   * confere o status configurado e o valor zero, e nunca lança.
   */
  await CreateReceivableFromServiceOrderService({
    serviceOrder: created,
    companyId,
    status: created.status,
    userId
  });

  return created;
};

export default CreateServiceOrderService;
