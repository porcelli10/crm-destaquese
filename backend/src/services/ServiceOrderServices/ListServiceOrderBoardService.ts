import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import Contact from "../../models/Contact";
import User from "../../models/User";
import {
  SERVICE_ORDER_STATUSES,
  STATUS_QUE_ENCERRAM,
  statusLabel
} from "./serviceOrderStatus";
import { buildServiceOrderWhere, PRAZOS } from "./serviceOrderFilters";
import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import { listarSituacoes } from "./situacoesDaOs";

interface Request {
  companyId: number;
  searchParam?: string;
  contactId?: string | number;
  dateFrom?: string;
  dateTo?: string;
  aguardandoPeca?: boolean | string;
  tipo?: string;
  tecnicoId?: string | number;
  prazo?: string;
}

export interface ColunaDoQuadro {
  /** "aberto" para a etapa fixa; "s:12" para a situação 12 da empresa. */
  key: string;
  status: string;
  /** Nulo = a etapa fixa (só as O.S. SEM situação); id = a situação da empresa. */
  situationId: number | null;
  color: string | null;
  label: string;
  total: number;
  // Soma de totalValue da coluna INTEIRA, não só das que vieram no limite —
  // é o "Total: R$" do cabeçalho, igual ao Kanban de atendimentos.
  valorTotal: number;
  orders: ServiceOrder[];
}

interface Response {
  columns: ColunaDoQuadro[];
  limitePorColuna: number;
}

/*
 * Quantas O.S. cada coluna carrega.
 *
 * O quadro nao pagina: um Kanban com "carregar mais" dentro da coluna nao e
 * um Kanban. Entao cada coluna traz as mais recentes e o cabecalho mostra o
 * total REAL — "50 de 312" e honesto, listar 312 cartoes trava a tela.
 *
 * Em 2026-08-13 a base inteira tinha 5 O.S., mas uma assistencia movimentada
 * faz dezenas por semana e "Concluido" so cresce.
 */
const LIMITE_POR_COLUNA = 50;

/**
 * O quadro de status das O.S.: uma coluna por status do fluxo.
 *
 * Diferente do Kanban de atendimentos, as colunas NAO sao configuraveis — sao
 * os status de `serviceOrderStatus.ts`, que o backend valida na gravacao. Nao
 * ha o que criar, renomear ou reordenar aqui: mexer no fluxo e mexer naquele
 * arquivo, e o quadro acompanha sozinho.
 *
 * Colunas vazias continuam aparecendo. Sao um passo do fluxo que existe mesmo
 * sem ninguem nele — sumir com "Reprovado" so porque nada foi reprovado ainda
 * esconderia para onde arrastar.
 */
const ListServiceOrderBoardService = async ({
  companyId,
  searchParam,
  contactId,
  dateFrom,
  dateTo,
  aguardandoPeca,
  tipo,
  tecnicoId,
  prazo
}: Request): Promise<Response> => {
  /*
   * O `status` NAO entra no filtro de propósito: o quadro mostra todas as
   * colunas, e filtrar por um status deixaria as outras seis vazias sem
   * explicacao. Busca e periodo valem — e vem do mesmo construtor que a
   * listagem usa, para os dois nunca discordarem.
   */
  const base = buildServiceOrderWhere({
    companyId,
    searchParam,
    contactId,
    dateFrom,
    dateTo,
    aguardandoPeca,
    tipo,
    tecnicoId,
    prazo
  });

  /*
   * Situações da empresa (2026-12-03) entram logo depois da etapa fixa a que
   * equivalem. A coluna da etapa fixa mostra só as O.S. SEM situação; cada
   * situação mostra as dela. Assim nenhuma O.S. aparece em duas colunas.
   */
  const situacoes = await listarSituacoes(companyId);
  const definicoes: { key: string; status: string; situacao: ServiceOrderSituation | null }[] = [];
  SERVICE_ORDER_STATUSES.forEach(status => {
    definicoes.push({ key: status, status, situacao: null });
    situacoes
      .filter(s => s.baseStatus === status)
      .forEach(s => definicoes.push({ key: `s:${s.id}`, status, situacao: s }));
  });

  const columns = await Promise.all(
    definicoes.map(async ({ key, status, situacao }) => {
      const cabecalho = {
        key,
        status,
        situationId: situacao ? situacao.id : null,
        color: situacao ? situacao.color : null,
        label: situacao ? situacao.name : statusLabel(status)
      };
      // Com filtro de prazo, a O.S. encerrada não conta: uma entregue com a
      // previsão no passado não está "vencida". A coluna aparece vazia.
      if (prazo && PRAZOS.includes(prazo as any) && STATUS_QUE_ENCERRAM.includes(status)) {
        return { ...cabecalho, total: 0, valorTotal: 0, orders: [] };
      }
      const where = {
        ...(base as any),
        status,
        situationId: situacao ? situacao.id : null
      };
      const [{ count, rows }, soma] = await Promise.all([
        ServiceOrder.findAndCountAll({
          where,
          limit: LIMITE_POR_COLUNA,
          distinct: true,
          // Recem-mexida primeiro: o cartao que acabou de chegar na coluna
          // aparece no topo dela, que e onde o usuario olha depois de arrastar.
          order: [["updatedAt", "DESC"]],
          include: [
            { model: ServiceOrderItem, as: "items" },
            { model: Contact, as: "contact", attributes: ["id", "name", "number"] },
            { model: User, as: "user", attributes: ["id", "name"] },
            { model: ServiceOrderSituation, as: "situation", attributes: ["id", "name", "color", "baseStatus"] }
          ]
        }),
        ServiceOrder.sum("totalValue", { where })
      ]);

      return {
        ...cabecalho,
        total: count,
        valorTotal: Number(soma) || 0,
        orders: rows
      };
    })
  );

  return { columns, limitePorColuna: LIMITE_POR_COLUNA };
};

export default ListServiceOrderBoardService;
