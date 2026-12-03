import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import { Op } from "sequelize";
import ServiceOrder from "../../models/ServiceOrder";
import { STATUS_QUE_ENCERRAM } from "./serviceOrderStatus";

/**
 * O que o card da lista de atendimentos mostra sobre a O.S. do cliente.
 *
 * É um RESUMO, montado por inclusão: a lista traz 40 atendimentos por página e
 * cada O.S. carrega itens, checklist, histórico e observações internas — nada
 * disso cabe num chip, e `internalNotes` não tem por que viajar para todo
 * mundo com a lista aberta.
 */
export interface ResumoDaOs {
  id: number;
  number: number;
  status: string;
  /** Situação da empresa (2026-12-03), quando a O.S. está numa. */
  situacao: { nome: string; cor: string } | null;
  equipmentType: string | null;
  brand: string | null;
  model: string | null;
  totalValue: number | null;
  deliveryForecast: Date | null;
  createdAt: Date;
  /** Quantas O.S. em andamento o contato tem — o chip mostra a mais recente. */
  emAndamento: number;
}

/**
 * A O.S. em andamento de cada contato, numa consulta só.
 *
 * Em LOTE, e não um `findOne` por atendimento: a lista monta 40 cards por
 * página, e é o mesmo caminho que as etiquetas e a janela de 24h já usam ali
 * (um `findAll` por ids e `setDataValue`). O `companyId` entra no `where` de
 * propósito, além dos ids: um contato de outra empresa nunca entra na lista,
 * mas a régua deste projeto é a mesma em todo lugar.
 *
 * "Em andamento" é `STATUS_QUE_ENCERRAM`, a régua única. Contato com mais de
 * uma O.S. aberta fica com a MAIS RECENTE (maior número) e a contagem ao lado —
 * o chip do card não tem espaço para duas, e é a mais nova que o atendente
 * está tratando.
 *
 * O vínculo é pelo CONTATO, não pelo ticket: a O.S. do balcão nasce sem ticket
 * (27 das 30 da base em 2026-09-10), e a do menu da conversa nasce com os dois.
 * Pelo contato os dois casos aparecem; pelo ticket só o segundo.
 */
const OsEmAndamentoPorContatoService = async (
  companyId: number,
  contactIds: number[]
): Promise<Map<number, ResumoDaOs>> => {
  const porContato = new Map<number, ResumoDaOs>();

  const ids = [...new Set(contactIds)].filter(
    id => Number.isInteger(id) && id > 0
  );
  if (ids.length === 0) return porContato;

  const ordens = await ServiceOrder.findAll({
    where: {
      companyId,
      contactId: { [Op.in]: ids },
      status: { [Op.notIn]: STATUS_QUE_ENCERRAM }
    },
    include: [{ model: ServiceOrderSituation, as: "situation", attributes: ["id", "name", "color"] }],
    attributes: [
      "id",
      "number",
      "status",
      "contactId",
      "equipmentType",
      "brand",
      "model",
      "totalValue",
      "deliveryForecast",
      "createdAt"
    ],
    order: [["number", "DESC"]]
  });

  ordens.forEach(os => {
    const atual = porContato.get(os.contactId);
    if (atual) {
      atual.emAndamento += 1;
      return;
    }
    porContato.set(os.contactId, {
      id: os.id,
      number: os.number,
      status: os.status,
      situacao: (os as any).situation
        ? { nome: (os as any).situation.name, cor: (os as any).situation.color }
        : null,
      equipmentType: os.equipmentType || null,
      brand: os.brand || null,
      model: os.model || null,
      totalValue: os.totalValue === null ? null : Number(os.totalValue),
      deliveryForecast: os.deliveryForecast || null,
      createdAt: os.createdAt,
      emAndamento: 1
    });
  });

  return porContato;
};

export default OsEmAndamentoPorContatoService;
