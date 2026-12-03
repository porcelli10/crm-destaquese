import ServiceOrderSituation from "../../models/ServiceOrderSituation";
import { randomUUID } from "crypto";

import AppError from "../../errors/AppError";
import ServiceOrder from "../../models/ServiceOrder";
import ServiceOrderItem from "../../models/ServiceOrderItem";
import Company from "../../models/Company";
import { ShowServiceOrderLogoService } from "./ServiceOrderLogoService";
import { isValidStatus, rotuloDaOs } from "./serviceOrderStatus";
import { termoDeGarantia } from "./serviceOrderChecklist";
import { fotosDaEntrada } from "./GenerateServiceOrderPdfService";
import { apresentacaoParaPaginaPublica } from "./ApresentacaoDaLojaService";
import { appendStatusHistory, reloadServiceOrder, emitServiceOrder } from "./helpers";

export const gerarToken = (): string => randomUUID().replace(/-/g, "");

const numero = (valor: any): number => {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
};

/**
 * O que o cliente pode ver da própria O.S.
 *
 * ## A lista é de INCLUSÃO, nunca de exclusão
 *
 * Devolver o registro inteiro e apagar dois campos é como o vazamento
 * acontece: alguém acrescenta uma coluna no model meses depois e ela sai pela
 * rota pública sem ninguém perceber. Aqui, campo novo só aparece se for
 * escrito nesta função.
 *
 * O que fica de fora, e por quê:
 *
 * - `devicePassword` — a SENHA do aparelho. Numa página sem login, isso é
 *   entregar o celular a quem tiver o link.
 * - `internalNotes` — recado entre técnicos ("cliente chato", "cobrar à
 *   vista"). Não foi escrito para o cliente ler.
 * - `customerDocument`, `address` — dados pessoais que a página não precisa
 *   mostrar para cumprir o objetivo dela.
 * - `statusHistory` — traz nome de funcionário e horários internos.
 * - `checklist` — o estado do aparelho é do TERMO assinado, e ali o cliente já
 *   tem a via dele. Repetir numa página pública convida a discussão sem a
 *   assinatura ao lado.
 */
/**
 * A URL da logo DA LOJA, do jeito que o resto do sistema monta URL de anexo.
 *
 * A pagina publica mostrava o nome da loja em texto e a marca **Destaque-se** no
 * rodape — ou seja, a unica logo que o cliente da loja via era de uma empresa da
 * qual ele nunca ouviu falar. O PDF, que e o mesmo documento, sempre usou a logo
 * cadastrada e nao tem marca nossa em lugar nenhum; a pagina agora espelha ele.
 *
 * Sem `BACKEND_URL` devolve NULO, nunca `undefined/public/x`: a pagina cai no
 * nome da loja em texto, que e o comportamento de antes. Mesma regua do
 * `{{link}}` da O.S. e do endereco do webhook de SMS.
 */
const urlDaLogo = (fileName: string | null): string | null => {
  const base = process.env.BACKEND_URL;

  if (!fileName || !base) return null;

  return `${base.replace(/\/+$/, "")}/public/${fileName}`;
};

/**
 * As fotos do aparelho na entrada, como URL pública. Elas já vão no PDF que o
 * cliente recebe, e o arquivo já mora em `public/` sem login — a página só
 * mostra o mesmo. `encodeURIComponent` no nome, que vem do banco; sem
 * `BACKEND_URL` a lista sai vazia, nunca com `undefined/public/x`.
 */
const urlsDasFotos = (bruto: any): string[] => {
  const base = process.env.BACKEND_URL;
  if (!base) return [];
  return fotosDaEntrada(bruto).map(
    nome => `${base.replace(/\/+$/, "")}/public/${encodeURIComponent(nome)}`
  );
};

const montarVisaoPublica = async (
  serviceOrder: ServiceOrder,
  company: Company | null,
  termo: string,
  logoFileName: string | null
) => {
  const itens = (serviceOrder.items || []).map(item => ({
    description: item.description,
    type: item.type,
    quantity: numero(item.quantity),
    unitPrice: numero(item.unitPrice),
    total: numero(item.quantity) * numero(item.unitPrice)
  }));

  return {
    number: serviceOrder.number,
    status: serviceOrder.status,
    statusLabel: rotuloDaOs(serviceOrder as any),
    statusColor: (serviceOrder as any).situation?.color || null,
    customerName: serviceOrder.customerName,
    equipmentType: serviceOrder.equipmentType,
    brand: serviceOrder.brand,
    model: serviceOrder.model,
    color: serviceOrder.color,
    reportedIssue: serviceOrder.reportedIssue,
    diagnosis: serviceOrder.diagnosis,
    solution: serviceOrder.solution,
    items: itens,
    discount: numero(serviceOrder.discount),
    totalValue: numero(serviceOrder.totalValue),
    warrantyDays: serviceOrder.warrantyDays,
    entryPhotos: urlsDasFotos(serviceOrder.entryPhotos),
    deliveryForecast: serviceOrder.deliveryForecast,
    openedAt: serviceOrder.openedAt || serviceOrder.createdAt,
    closedAt: serviceOrder.closedAt,
    /*
     * Só faz sentido oferecer aprovação enquanto o orçamento está na mesa.
     * Depois de aprovado ou reprovado, o botão vira uma forma de o cliente
     * mudar de ideia sozinho no meio do conserto.
     */
    canApprove: serviceOrder.status === "orcamento" && numero(serviceOrder.totalValue) > 0,
    /*
     * A resposta e montada campo a campo de proposito (ver o topo do arquivo), e
     * a logo entra aqui: e o nome do ARQUIVO virando URL publica, nada sensivel.
     */
    company: company
      ? { name: company.name, logoUrl: urlDaLogo(logoFileName) }
      : null,
    warrantyTerms: termo,
    // Fachada, foto do responsável e o texto da loja — as mesmas do PDF. Só
    // URLs e textos que a própria loja escreveu para o cliente ler.
    storeIntro: await apresentacaoParaPaginaPublica(serviceOrder.companyId)
  };
};

export const showByToken = async (token: string) => {
  if (!token || token.length < 16) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  const serviceOrder = await ServiceOrder.findOne({
    where: { publicToken: token },
    include: [{ model: ServiceOrderItem, as: "items" }, { model: ServiceOrderSituation, as: "situation", attributes: ["id", "name", "color"] }]
  });

  /*
   * Token errado e O.S. inexistente respondem a MESMA coisa. Diferenciar as
   * duas ("token inválido" x "não encontrada") contaria a quem está tentando
   * adivinhar se ele chegou perto.
   */
  if (!serviceOrder) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  const company = await Company.findByPk(serviceOrder.companyId);
  const termo = await termoDeGarantia(serviceOrder.companyId);
  /*
   * O MESMO servico que o PDF usa — ele ja trata o registro apontando para
   * arquivo que nao existe mais (restauracao de backup, limpeza manual da
   * pasta) devolvendo vazio em vez de um link quebrado. Uma segunda leitura do
   * Settings aqui perderia essa guarda.
   */
  const { fileName } = await ShowServiceOrderLogoService(serviceOrder.companyId);

  return montarVisaoPublica(serviceOrder, company, termo, fileName);
};

/**
 * O cliente aprova ou reprova o orçamento pela página pública.
 *
 * Passa pelo caminho de sempre? **Não** — e é de propósito. O
 * `UpdateServiceOrderService` dispara baixa de estoque, conta a receber e
 * aviso ao cliente, e recebe `userId` de quem mexeu. Aqui não há usuário
 * logado: quem clicou foi o cliente, de fora.
 *
 * Então esta função faz o mínimo — status + histórico + emit — e deixa os
 * ganchos para quando a loja mexer na O.S. pelo painel. Aprovar orçamento não
 * é o momento de baixar peça: a oficina ainda vai pegar o aparelho.
 */
export const decideByToken = async (
  token: string,
  decisao: "aprovado" | "reprovado"
) => {
  if (!isValidStatus(decisao) || !["aprovado", "reprovado"].includes(decisao)) {
    throw new AppError("ERR_INVALID_SERVICE_ORDER_STATUS");
  }

  const serviceOrder = await ServiceOrder.findOne({
    where: { publicToken: token }
  });

  if (!serviceOrder) {
    throw new AppError("ERR_NO_SERVICE_ORDER_FOUND", 404);
  }

  /*
   * Só de "orcamento" para frente. Sem esta trava, alguém com o link
   * reprovaria uma O.S. já concluída — ou aprovaria de novo uma que a loja
   * tinha reprovado, semanas depois.
   */
  if (serviceOrder.status !== "orcamento") {
    throw new AppError("ERR_SERVICE_ORDER_NOT_AWAITING_APPROVAL");
  }

  await serviceOrder.update({
    status: decisao,
    statusHistory: appendStatusHistory(serviceOrder.statusHistory, {
      status: decisao,
      // Sem userId: a decisão não é de ninguém da loja. O nome deixa isso
      // explícito no histórico, em vez de parecer que um atendente mexeu.
      userName: "Cliente (link público)"
    }),
    ...(decisao === "aprovado" && !serviceOrder.approvedAt
      ? { approvedAt: new Date() }
      : {})
  });

  const atualizada = await reloadServiceOrder(serviceOrder.id);

  // O painel precisa ver a decisão chegar sem recarregar a página.
  emitServiceOrder(serviceOrder.companyId, "update", atualizada);

  const company = await Company.findByPk(serviceOrder.companyId);
  const termo = await termoDeGarantia(serviceOrder.companyId);
  const { fileName } = await ShowServiceOrderLogoService(serviceOrder.companyId);

  return montarVisaoPublica(atualizada, company, termo, fileName);
};
