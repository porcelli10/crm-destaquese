

import ChargeDispatch from "../../models/ChargeDispatch";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import User from "../../models/User";

/**
 * O histórico de cobranças enviadas, para a tela.
 *
 * ## Por que existe, se já há `GET /api/charges/history`
 *
 * Aquela é por LANÇAMENTO e por `tokenAuth` — serve ao ERP perguntando de uma
 * fatura. Esta é a lista da EMPRESA, por `isAuth`, e responde outra pergunta:
 * "o que o CRM mandou, e o que falhou?". Servir as duas com a mesma rota
 * obrigaria o painel a passar um token de conexão, que ele não tem.
 */

export interface DisparoParaTela {
  id: number;
  em: Date;
  origem: string;
  entregue: boolean;
  etapa: string | null;
  prazoEmDias: number | null;
  diasEmAtraso: number | null;
  mensagem: string | null;
  canais: Record<string, { ok: boolean; motivo?: string; detalhe?: string }>;
  cliente: { id: number; nome: string | null } | null;
  usuario: { id: number; nome: string } | null;
  lancamento: {
    id: number;
    descricao: string | null;
    valor: number;
    vencimento: string | null;
  } | null;
}

const paraTela = (d: ChargeDispatch): DisparoParaTela => ({
  id: d.id,
  em: d.createdAt,
  origem: d.origin,
  entregue: d.delivered,
  etapa: d.stepName || null,
  prazoEmDias: d.stepOffsetDays,
  diasEmAtraso: d.daysOverdue,
  mensagem: d.message || null,
  canais: d.results || {},
  cliente: d.financialEntry?.contact
    ? {
        id: d.financialEntry.contact.id,
        nome: d.financialEntry.contact.name || null
      }
    : null,
  // Nulo é o caso NORMAL: a régua não tem pessoa por trás.
  usuario: d.user ? { id: d.user.id, nome: d.user.name } : null,
  lancamento: d.financialEntry
    ? {
        id: d.financialEntry.id,
        descricao: d.financialEntry.description || null,
        // DECIMAL volta como string do driver.
        valor: Number(d.financialEntry.amount) || 0,
        vencimento: d.financialEntry.dueDate || null
      }
    : null
});

const ListarDisparosService = async ({
  companyId,
  origem,
  entregue,
  pagina = 1,
  porPagina = 25
}: {
  companyId: number;
  /** "regua" | "manual" */
  origem?: string;
  /** "sim" | "nao" */
  entregue?: string;
  pagina?: number;
  porPagina?: number;
}): Promise<{
  disparos: DisparoParaTela[];
  total: number;
  pagina: number;
  porPagina: number;
  resumo: { total: number; entregues: number; falharam: number };
}> => {
  const where: any = { companyId };

  // Lista fechada, como os status do relatório: valor fora dela é IGNORADO, não
  // interpolado — ainda que aqui o Sequelize já escape.
  if (origem === "regua" || origem === "manual") where.origin = origem;
  if (entregue === "sim") where.delivered = true;
  if (entregue === "nao") where.delivered = false;

  const limite = Math.max(1, Math.min(Number(porPagina) || 25, 100));
  const paginaAtual = Math.max(1, Number(pagina) || 1);

  const { rows, count } = await ChargeDispatch.findAndCountAll({
    where,
    include: [
      {
        model: FinancialEntry,
        attributes: ["id", "description", "amount", "dueDate"],
        include: [{ model: Contact, attributes: ["id", "name"] }]
      },
      { model: User, attributes: ["id", "name"] }
    ],
    order: [["createdAt", "DESC"]],
    limit: limite,
    offset: (paginaAtual - 1) * limite,
    /*
     * `distinct` porque há include com hasMany por baixo (a entrada financeira
     * traz o contato): sem ele o `count` conta linhas do JOIN e a paginação
     * passa a mentir sobre quantas páginas existem.
     */
    distinct: true
  });

  /*
   * O resumo é agregado no BANCO, não somado sobre a página — somar a página
   * daria o total DELA com cara de total geral, a mesma divergência que faz um
   * relatório "não bater".
   */
  const total = await ChargeDispatch.count({ where: { companyId } });
  const entregues = await ChargeDispatch.count({
    where: { companyId, delivered: true }
  });

  return {
    disparos: rows.map(paraTela),
    total: count,
    pagina: paginaAtual,
    porPagina: limite,
    resumo: { total, entregues, falharam: total - entregues }
  };
};

export default ListarDisparosService;

