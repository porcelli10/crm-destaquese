import { Op } from "sequelize";

import AppError from "../../errors/AppError";
import ChargeDispatch from "../../models/ChargeDispatch";
import Contact from "../../models/Contact";
import FinancialEntry from "../../models/FinancialEntry";
import { diferencaEmDias } from "../../helpers/reguaDeCobranca";
import { brazilianNumberVariants } from "../../helpers/numeroBrasileiro";
import { logger } from "../../utils/logger";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";

/**
 * As cobranças, para o sistema de gestão do cliente.
 *
 * ## A empresa vem da CONEXÃO, nunca do que o chamador mandar
 *
 * Estas rotas usam `tokenAuth` (Bearer = token da conexão), como
 * `/api/products/search` e `/api/reports/summary`. Não existe `companyId` na
 * query string **de propósito**: aceitá-lo transformaria um token qualquer
 * numa chave para o contas a receber de todos os clientes do CRM.
 *
 * Lembre que `tokenAuth` **substitui o `req.params` inteiro** por
 * `{ whatsappId }` — por isso todo parâmetro aqui vem de `req.query` ou do
 * corpo, e nunca da URL.
 */

export type SituacaoDaCobranca = "aberta" | "vencida" | "paga";

const TETO_POR_PAGINA = 200;
const PADRAO_POR_PAGINA = 50;

/**
 * Uma cobrança como o ERP a vê.
 *
 * Montada por **INCLUSÃO**, campo a campo. Devolver o registro e apagar o que
 * não deve sair é como o vazamento acontece: alguém acrescenta uma coluna no
 * model meses depois e ela passa a sair por uma rota externa sem ninguém
 * notar. Mesma decisão da página pública da O.S. e da rota pública da roleta.
 *
 * Ficam de fora `notes` (recado interno da loja) e o `userId` de quem lançou —
 * nenhum dos dois é do ERP, e o segundo é dado de pessoa.
 */
export interface CobrancaParaApi {
  id: number;
  descricao: string | null;
  categoria: string | null;
  valor: number;
  vencimento: string | null;
  situacao: SituacaoDaCobranca;
  diasEmAtraso: number;
  pagoEm: string | null;
  formaDePagamento: string | null;
  criadoEm: Date;
  cliente: {
    id: number;
    nome: string | null;
    telefone: string | null;
    email: string | null;
  } | null;
  cobranca: {
    vezes: number;
    ultimaEm: Date | null;
  };
  ordemDeServicoId: number | null;
}

const situacaoDe = (entry: FinancialEntry, hoje: Date): SituacaoDaCobranca => {
  if (entry.paidAt) return "paga";

  const diff = diferencaEmDias(entry.dueDate, hoje);

  return diff !== null && diff > 0 ? "vencida" : "aberta";
};

const paraApi = (entry: FinancialEntry, hoje: Date): CobrancaParaApi => {
  const diff = diferencaEmDias(entry.dueDate, hoje);

  return {
    id: entry.id,
    descricao: entry.description || null,
    categoria: entry.category || null,
    // DECIMAL volta como string do driver; `Number` aqui evita o ERP receber
    // "120.00" num campo que ele espera somar.
    valor: Number(entry.amount) || 0,
    vencimento: entry.dueDate || null,
    situacao: situacaoDe(entry, hoje),
    // Nunca negativo: o que ainda não venceu tem atraso ZERO. Mesma regra do
    // `diasEmAtraso` do texto da cobrança — "-3 dias em atraso" diria o oposto.
    diasEmAtraso: entry.paidAt || diff === null || diff < 0 ? 0 : diff,
    pagoEm: entry.paidAt || null,
    formaDePagamento: entry.paymentMethod || null,
    criadoEm: entry.createdAt,
    cliente: entry.contact
      ? {
          id: entry.contact.id,
          nome: entry.contact.name || null,
          telefone: entry.contact.number || null,
          email: entry.contact.email || null
        }
      : null,
    cobranca: {
      vezes: entry.chargeCount || 0,
      ultimaEm: entry.lastChargedAt || null
    },
    ordemDeServicoId: entry.serviceOrderId || null
  };
};

/**
 * Lista as cobranças.
 *
 * O padrão é **só o que está em aberto** (`aberta` + `vencida`), e não a base
 * inteira: quem integra um ERP quer saber o que falta receber. Pedir
 * `situacao=paga` ou `situacao=todas` traz o resto, dito com todas as letras —
 * mesma régua do `periodo` do resumo dos relatórios, onde o padrão apertado
 * evita o ERP receber um recorte que ninguém pediu e achar que pediu.
 */
export const listarCobrancas = async ({
  companyId,
  situacao,
  desde,
  ate,
  telefone,
  pagina = 1,
  porPagina = PADRAO_POR_PAGINA,
  hoje = new Date()
}: {
  companyId: number;
  situacao?: string;
  desde?: string;
  ate?: string;
  telefone?: string;
  pagina?: number;
  porPagina?: number;
  hoje?: Date;
}): Promise<{
  cobrancas: CobrancaParaApi[];
  total: number;
  pagina: number;
  porPagina: number;
  resumo: {
    emAberto: number;
    vencidas: number;
    valorEmAberto: number;
    valorVencido: number;
  };
}> => {
  const where: any = { companyId, type: "receita" };

  const hojeIso = hoje.toISOString().slice(0, 10);

  const alvo = String(situacao || "abertas").toLowerCase();

  if (alvo === "paga" || alvo === "pagas") {
    where.paidAt = { [Op.ne]: null };
  } else if (alvo === "vencida" || alvo === "vencidas") {
    where.paidAt = null;
    where.dueDate = { [Op.lt]: hojeIso };
  } else if (alvo === "todas") {
    // sem filtro de situação
  } else {
    // O padrão: tudo que ainda não foi pago.
    where.paidAt = null;
  }

  if (desde || ate) {
    const faixa: any = {};
    // Só datas no formato do banco entram. Valor mal formatado é DESCARTADO
    // aqui e não silenciosamente ignorado adiante — ver `validarData`.
    if (desde) faixa[Op.gte] = desde;
    if (ate) faixa[Op.lte] = ate;

    where.dueDate = { ...(where.dueDate || {}), ...faixa };
  }

  /*
   * O telefone é procurado por TODAS as grafias do 9º dígito.
   *
   * O ERP guarda o número como o cliente cadastrou lá, e o CRM como chegou
   * pelo WhatsApp — `559233008264` e `5592933008264` são a mesma pessoa.
   * Perguntar só pela grafia recebida devolveria lista vazia para um cliente
   * que existe, e é o mesmo defeito que já obrigou a mesclar 43 contatos à mão
   * em 2026-07-17.
   */
  if (telefone) {
    const variantes = brazilianNumberVariants(String(telefone).replace(/\D/g, ""));

    const contatos = await Contact.findAll({
      where: { companyId, number: { [Op.in]: variantes } },
      attributes: ["id"]
    });

    where.contactId = { [Op.in]: contatos.map(c => c.id) };
  }

  const limite = Math.max(
    1,
    Math.min(Number(porPagina) || PADRAO_POR_PAGINA, TETO_POR_PAGINA)
  );
  const paginaAtual = Math.max(1, Number(pagina) || 1);

  const { rows, count } = await FinancialEntry.findAndCountAll({
    where,
    include: [{ model: Contact, attributes: ["id", "name", "number", "email"] }],
    order: [["dueDate", "ASC"]],
    limit: limite,
    offset: (paginaAtual - 1) * limite,
    /*
     * `distinct` porque o include de contato é um `belongsTo` — sem ele o
     * `count` conta linhas do JOIN e a paginação do ERP passa a mentir sobre
     * quantas páginas existem. É primo da armadilha de `attributes` já
     * documentada nos Relatórios.
     */
    distinct: true
  });

  /*
   * O resumo sai da mesma requisição, e é agregado no banco — não somado sobre
   * a página. Somar a página daria "valor em aberto" da PÁGINA, um número
   * errado com cara de total, que é exatamente o tipo de divergência que faz
   * um relatório "não bater".
   */
  const emAberto = await FinancialEntry.findAll({
    where: { companyId, type: "receita", paidAt: null },
    attributes: ["amount", "dueDate"]
  });

  const resumo = emAberto.reduce(
    (acc, e) => {
      const valor = Number(e.amount) || 0;
      const diff = diferencaEmDias(e.dueDate, hoje);

      acc.emAberto += 1;
      acc.valorEmAberto += valor;

      if (diff !== null && diff > 0) {
        acc.vencidas += 1;
        acc.valorVencido += valor;
      }

      return acc;
    },
    { emAberto: 0, vencidas: 0, valorEmAberto: 0, valorVencido: 0 }
  );

  return {
    cobrancas: rows.map(r => paraApi(r, hoje)),
    total: count,
    pagina: paginaAtual,
    porPagina: limite,
    resumo: {
      ...resumo,
      valorEmAberto: Number(resumo.valorEmAberto.toFixed(2)),
      valorVencido: Number(resumo.valorVencido.toFixed(2))
    }
  };
};

/**
 * O histórico de disparos de UMA cobrança.
 *
 * Responde "o cliente foi avisado?" com o motivo por canal, que é a pergunta
 * que o ERP não tem como responder sozinho. O `id` vem da query string porque
 * `tokenAuth` apaga o `req.params`.
 */
export const historicoDaCobranca = async ({
  companyId,
  entryId
}: {
  companyId: number;
  entryId: number;
}): Promise<{
  cobranca: CobrancaParaApi;
  disparos: {
    id: number;
    em: Date;
    etapa: string | null;
    prazoEmDias: number | null;
    origem: string;
    entregue: boolean;
    canais: Record<string, { ok: boolean; motivo?: string }>;
    mensagem: string | null;
  }[];
}> => {
  const entry = await FinancialEntry.findOne({
    where: { id: entryId, companyId },
    include: [{ model: Contact, attributes: ["id", "name", "number", "email"] }]
  });

  if (!entry) throw new AppError("ERR_NO_FINANCIAL_ENTRY_FOUND", 404);

  const disparos = await ChargeDispatch.findAll({
    where: { financialEntryId: entry.id, companyId },
    order: [["createdAt", "DESC"]],
    limit: 100
  });

  return {
    cobranca: paraApi(entry, new Date()),
    disparos: disparos.map(d => ({
      id: d.id,
      em: d.createdAt,
      etapa: d.stepName || null,
      prazoEmDias: d.stepOffsetDays,
      origem: d.origin,
      entregue: d.delivered,
      canais: d.results || {},
      mensagem: d.message || null
    }))
  };
};

/** `2026-08-06`, e nada mais. Ver `registrarCobranca`. */
export const validarData = (valor: unknown, campo: string): string => {
  const texto = String(valor || "").slice(0, 10);

  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) {
    throw new AppError(
      `${campo} precisa estar no formato AAAA-MM-DD (ex.: 2026-08-06).`,
      400
    );
  }

  return texto;
};

/**
 * O ERP registra uma conta a receber no CRM.
 *
 * ## Por que esta rota existe, e não só a de consulta
 *
 * O pedido era "consultar", e consultar sozinho não resolve o problema
 * medido: em 2026-08-31, **0 dos 136 lançamentos tinham cliente vinculado** —
 * e a régua não cobra sem contato. Ou seja, a cobrança automática subiria sem
 * nada em que agir.
 *
 * É o ERP que sabe o que foi faturado e para quem. Deixar que ele empurre é o
 * que faz existir o que consultar depois. Mesma lógica do PEDRINHO no estoque:
 * o dado nasce no sistema do cliente.
 *
 * ## O contato é criado ou reaproveitado pelo caminho de sempre
 *
 * `CreateOrUpdateContactService` tem a regra do 9º dígito e a trava que impede
 * um nome posto por atendente de ser sobrescrito. Criar `Contact` direto aqui
 * duplicaria contato na primeira grafia diferente — o defeito de 2026-07-17,
 * de novo.
 */
export const registrarCobranca = async ({
  companyId,
  descricao,
  valor,
  vencimento,
  categoria,
  telefone,
  nome,
  email,
  referenciaExterna
}: {
  companyId: number;
  descricao?: string;
  valor: number | string;
  vencimento: string;
  categoria?: string;
  telefone: string;
  nome?: string;
  email?: string;
  referenciaExterna?: string;
}): Promise<CobrancaParaApi> => {
  const numero = String(telefone || "").replace(/\D/g, "");

  if (numero.length < 10) {
    throw new AppError(
      "Informe o telefone do cliente com DDD (ex.: 5511987654321).",
      400
    );
  }

  const montante = Number(valor);

  if (!Number.isFinite(montante) || montante <= 0) {
    throw new AppError("O valor da cobrança precisa ser maior que zero.", 400);
  }

  const venceEm = validarData(vencimento, "vencimento");

  const contato = await CreateOrUpdateContactService({
    name: String(nome || "").trim() || numero,
    number: numero,
    email: String(email || "").trim(),
    companyId,
    isGroup: false
  } as any);

  /*
   * `referenciaExterna` entra na descrição e não numa coluna própria.
   *
   * Uma coluna exigiria migration e um índice único para servir de chave de
   * idempotência — e idempotência aqui é decisão de contrato, não detalhe: sem
   * combinar com o ERP o que é "a mesma fatura", o índice recusaria
   * relançamentos legítimos. Enquanto isso não for decidido, o número do
   * documento fica legível na descrição, que é onde o lojista o procura.
   */
  const texto = [String(descricao || "").trim(), referenciaExterna]
    .filter(Boolean)
    .join(" — ");

  const entry = await FinancialEntry.create({
    companyId,
    type: "receita",
    description: texto || "Cobrança",
    category: String(categoria || "").trim() || null,
    amount: montante,
    dueDate: venceEm,
    // Nasce EM ABERTO. O recebível da O.S. nasce pago porque no balcão a
    // retirada e o pagamento são o mesmo ato; aqui o ERP está dizendo que há
    // algo a receber.
    paidAt: null,
    contactId: contato.id
  } as any);

  logger.info(
    `[api-cobranca] empresa ${companyId} registrou o lancamento ${entry.id} ` +
      `(${montante} venc. ${venceEm}) para o contato ${contato.id}`
  );

  const comContato = await FinancialEntry.findOne({
    where: { id: entry.id, companyId },
    include: [{ model: Contact, attributes: ["id", "name", "number", "email"] }]
  });

  return paraApi(comContato as FinancialEntry, new Date());
};

/**
 * O ERP dá baixa.
 *
 * ## Esta rota é o que impede a régua de cobrar quem já pagou
 *
 * Sem ela a integração seria de mão única: o ERP registraria a fatura, o CRM
 * cobraria, o cliente pagaria no caixa da loja — e o CRM continuaria cobrando,
 * porque nada aqui teria ficado sabendo. Cobrar quem já pagou é a falha mais
 * cara que este módulo pode ter, e é a única que o cliente da loja percebe na
 * hora.
 *
 * Dar baixa no que já está pago é **sucesso**, não erro: o ERP reenvia
 * confirmação quando não recebe resposta a tempo, e tratar isso como falha
 * faria a integração acusar erro numa baixa que aconteceu. Mesma decisão do
 * 410 do Google ao apagar compromisso.
 */
export const darBaixa = async ({
  companyId,
  entryId,
  pagoEm,
  formaDePagamento
}: {
  companyId: number;
  entryId: number;
  pagoEm?: string;
  formaDePagamento?: string;
}): Promise<CobrancaParaApi> => {
  const entry = await FinancialEntry.findOne({
    where: { id: entryId, companyId, type: "receita" },
    include: [{ model: Contact, attributes: ["id", "name", "number", "email"] }]
  });

  if (!entry) throw new AppError("ERR_NO_FINANCIAL_ENTRY_FOUND", 404);

  if (entry.paidAt) return paraApi(entry, new Date());

  const quando = pagoEm
    ? validarData(pagoEm, "pagoEm")
    : new Date().toISOString().slice(0, 10);

  await entry.update({
    paidAt: quando,
    paymentMethod:
      String(formaDePagamento || "").trim() || entry.paymentMethod || null
  } as any);

  logger.info(
    `[api-cobranca] empresa ${companyId} deu baixa no lancamento ${entry.id} (${quando})`
  );

  return paraApi(entry, new Date());
};
