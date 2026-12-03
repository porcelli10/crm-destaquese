import ConversasSemRespostaService from "../services/TicketServices/ConversasSemRespostaService";
import { usuarioVeTodas } from "../helpers/podeVerTodasAsConversas";
import { Request, Response } from "express";
import { getIO } from "../libs/socket";
import AppError from "../errors/AppError";
import Ticket from "../models/Ticket";
import Contact from "../models/Contact";
import EmitTicketUpdate from "../services/TicketServices/EmitTicketUpdate";
import { colunaEhDeFechamento } from "../helpers/colunaDoCard";
import { ehCanalDaVenda } from "../helpers/canalDaVenda";
import { tipoDoValorDoCorpo } from "../helpers/tipoDoValor";
import {
  ehOrigemDoLead,
  nomeDoContatoParaGravar
} from "../helpers/origemDoLeadManual";
import TicketReferral from "../models/TicketReferral";
import TicketOrigin from "../models/TicketOrigin";
import resumoDoAnuncio from "../helpers/resumoDoAnuncio";
import GerarPdfDaConversaService from "../services/TicketServices/GerarPdfDaConversaService";
import ListTicketEventsService from "../services/TicketEventServices/ListTicketEventsService";
import MarcarComoLidaService from "../services/TicketServices/MarcarComoLidaService";
import MarcarComoNaoLidoService from "../services/TicketServices/MarcarComoNaoLidoService";

import CreateTicketService from "../services/TicketServices/CreateTicketService";
import DeleteTicketService from "../services/TicketServices/DeleteTicketService";
import ListTicketsService from "../services/TicketServices/ListTicketsService";
import ShowTicketUUIDService from "../services/TicketServices/ShowTicketFromUUIDService";
import ShowTicketService from "../services/TicketServices/ShowTicketService";
import UpdateTicketService from "../services/TicketServices/UpdateTicketService";
import ListTicketsServiceKanban from "../services/TicketServices/ListTicketsServiceKanban";
import CreateKanbanCardService from "../services/TicketServices/CreateKanbanCardService";
import SetKanbanValueService from "../services/TicketServices/SetKanbanValueService";
import SetTicketStageService from "../services/TicketServices/SetTicketStageService";
import PainelAoVivoService from "../services/TicketServices/PainelAoVivoService";
import AcaoEmLoteNoKanbanService, {
  AcaoEmLote
} from "../services/TicketServices/AcaoEmLoteNoKanbanService";
import { salaDeFila } from "../libs/salasDeSocket";
import ValidarDestinoDoTicketService from "../services/TicketServices/ValidarDestinoDoTicketService";
import TravaDeDonoDoTicketService from "../services/TicketServices/TravaDeDonoDoTicketService";
import { ehParticipante } from "../services/TicketServices/EhParticipanteDoTicket";
import TravaDaRaiaAoFinalizarService from "../services/TicketServices/TravaDaRaiaAoFinalizarService";
import { resolverPeriodo } from "../helpers/periodoDoRelatorio";

type IndexQuery = {
  searchParam: string;
  pageNumber: string;
  status: string;
  date: string;
  updatedAt?: string;
  showAll: string;
  withUnreadMessages: string;
  queueIds: string;
  tags: string;
  // Etiquetas "qualquer uma": o seletor da faixa de filtros da lista.
  anyTags?: string;
  // Tags a EXCLUIR do resultado. Usado pela aba "Aguardando", que não deve
  // repetir os tickets já listados na aba Suporte.
  excludeTags?: string;
  users: string;
  // Conexões a filtrar. Mesmo nome de parâmetro dos Relatórios, que já
  // filtram por conexão — vocabulário único entre as duas telas.
  whatsapps?: string;
  isGroup?: string;
  // "true": só atendimentos cujo contato tem O.S. em andamento (aba Com O.S.).
  comOs?: string;
  // "aberta" | "acabando" | "fechada": estado da janela de 24h.
  janela?: string;
};

interface TicketData {
  contactId: number;
  status: string;
  queueId: number;
  userId: number;
  whatsappId: string;
  useIntegration: boolean;
  promptId: number;
  integrationId: number;
  // Por que o atendimento foi finalizado. Vêm do modal de finalizar e só são
  // olhados quando `status` é `closed` — quem valida é o
  // `ResolverMotivoDeFinalizacaoService`, chamado pelo `UpdateTicketService`.
  closeReasonId?: number | null;
  closeNote?: string | null;
}

export const index = async (req: Request, res: Response): Promise<Response> => {
  const {
    pageNumber,
    status,
    date,
    updatedAt,
    searchParam,
    showAll,
    queueIds: queueIdsStringified,
    excludeTags: excludeTagsStringified,
    tags: tagIdsStringified,
    anyTags: anyTagsStringified,
    users: userIdsStringified,
    whatsapps: whatsappIdsStringified,
    withUnreadMessages,
    isGroup,
    comOs,
    janela
  } = req.query as IndexQuery;

  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let tagsIds: number[] = [];
  let usersIds: number[] = [];
  let whatsappsIds: number[] = [];

  if (queueIdsStringified) {
    queueIds = JSON.parse(queueIdsStringified);
  }

  let excludeTagsIds: number[] = [];
  if (excludeTagsStringified) {
    excludeTagsIds = JSON.parse(excludeTagsStringified);
  }

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  let anyTagsIds: number[] = [];
  if (anyTagsStringified) {
    anyTagsIds = JSON.parse(anyTagsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  if (whatsappIdsStringified) {
    whatsappsIds = JSON.parse(whatsappIdsStringified);
  }

  const { tickets, count, hasMore } = await ListTicketsService({
    searchParam,
    tags: tagsIds,
    anyTags: anyTagsIds,
    excludeTags: excludeTagsIds,
    users: usersIds,
    whatsapps: whatsappsIds,
    pageNumber,
    status,
    date,
    updatedAt,
    showAll,
    userId,
    queueIds,
    withUnreadMessages,
    isGroup,
    comOs,
    janela,
    companyId
  });
  return res.status(200).json({ tickets, count, hasMore });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { contactId, status, userId, queueId, whatsappId }: TicketData = req.body;
  const { companyId } = req.user;

  await ValidarDestinoDoTicketService({ companyId, queueId, userId });

  const ticket = await CreateTicketService({
    contactId,
    status,
    userId,
    companyId,
    queueId,
    whatsappId
  });

  // Ia para a sala `ticket.status` ("open"), que ninguém ocupa — as salas
  // reais levam a empresa. O atendimento novo só aparecia nas outras telas
  // depois de um F5.
  await EmitTicketUpdate(ticket.id, companyId);
  return res.status(200).json(ticket);
};

// Cria manualmente um card do Kanban (contato + atendimento + tag da coluna)
export const kanbanCard = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { name, number, tagId } = req.body as {
    name: string;
    number: string;
    tagId?: number;
  };
  const { companyId } = req.user;

  const { ticket, contact } = await CreateKanbanCardService({
    name,
    number,
    tagId,
    companyId
  });

  const io = getIO();
  io.to(`company-${companyId}-mainchannel`).emit(`company-${companyId}-ticket`, {
    action: "update",
    ticket
  });

  return res.status(200).json({
    ticketId: ticket.id,
    uuid: ticket.uuid,
    contact: { id: contact.id, name: contact.name, number: contact.number }
  });
};

// GET /kanban/tickets/:ticketId/value-history — lançamentos de valor do card
export const kanbanValueHistory = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const TicketValueHistory = (await import("../models/TicketValueHistory")).default;
  const User = (await import("../models/User")).default;
  const linhas = await TicketValueHistory.findAll({
    where: { ticketId, companyId },
    include: [{ model: User, attributes: ["id", "name"], required: false }],
    order: [["valueDate", "DESC"], ["id", "DESC"]],
    limit: 100
  });
  return res.status(200).json(
    linhas.map((l: any) => ({
      id: l.id,
      value: l.value,
      previousValue: l.previousValue,
      valueDate: l.valueDate,
      valueKind: l.valueKind ?? null,
      isAdditionalSale: !!l.isAdditionalSale,
      createdAt: l.createdAt,
      user: l.user ? { id: l.user.id, name: l.user.name } : null
    }))
  );
};

// DELETE /kanban/tickets/:ticketId/value-history/:historyId — desfaz uma
// "Nova venda" lançada por engano (2026-12-03).
export const desfazerVendaNova = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId, historyId } = req.params;
  const { companyId, profile } = req.user;
  const DesfazerVendaNovaService = (await import("../services/TicketServices/DesfazerVendaNovaService")).default;
  const { ticket, valorDesfeito } = await DesfazerVendaNovaService({
    ticketId,
    companyId,
    historyId,
    actionUserId: Number(req.user.id) || null,
    ehAdmin: profile === "admin"
  });
  return res.status(200).json({ ticketId: ticket.id, value: ticket.value, valorDesfeito });
};

// PUT /kanban/tickets/:ticketId/value — define o valor do negócio do card
export const setKanbanValue = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { value, moverParaFechamento, valueDate, valueKind, novaVenda } = req.body as {
    value: number;
    moverParaFechamento?: boolean;
    valueDate?: string;
    valueKind?: unknown;
    novaVenda?: boolean;
  };
  // Tipo ilegível é tratado como "não veio": não apaga o gravado nem recusa o
  // valor — o número é o que a pessoa veio salvar.
  const tipo = tipoDoValorDoCorpo(valueKind);

  const { ticket, movedToColumn } = await SetKanbanValueService({
    ticketId,
    companyId,
    value,
    valueDate,
    valueKind: tipo,
    // `value` é o valor desta venda, somado ao total (o cliente voltou).
    novaVenda: novaVenda === true,
    // Só `false` dito com todas as letras deixa o card onde está.
    moverParaFechamento: moverParaFechamento !== false,
    // Marcada com todas as letras, a caixa fecha também o card que já tinha
    // valor (o orçamento lançado antes da venda). Sem isto ela só valia no
    // primeiro lançamento, e o card com orçamento não tinha como fechar pelo
    // valor (Empresa 1, Vitor, 05/11). Ausente (bundle antigo) não força.
    forcarFechamento: moverParaFechamento === true,
    // Quem lançou o valor. Lançar valor MOVE o card para a coluna de
    // fechamento, e é por este autor que a venda ganha um vendedor no
    // relatório — sem ele, ela cai em "sem vendedor".
    actionUserId: Number(req.user.id) || null
  });

  return res.status(200).json({
    ticketId: ticket.id,
    value: ticket.value,
    valueAt: ticket.valueAt,
    valueKind: ticket.valueKind ?? null,
    movedToColumn,
    // Lançar o valor moveu o card para a coluna de fechamento: é uma venda
    // fechando agora, e a tela pergunta como ela foi feita.
    pedirCanalDaVenda: !!movedToColumn
  });
};

/**
 * Move o atendimento para uma etapa do funil, a partir da tela do ticket.
 *
 * `tagId: null` tira o card do funil — é o equivalente a arrastar para
 * "Aberto" no Kanban, onde a primeira coluna não é uma tag de verdade.
 */
/**
 * Devolve o atendimento à lista como não lido.
 *
 * Quem enxerga o atendimento pode marcá-lo: é um lembrete de quem está lendo,
 * e a régua é a mesma de abrir a conversa.
 */
export const marcarComoNaoLido = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const ticket = await MarcarComoNaoLidoService({ ticketId, companyId });

  return res.status(200).json({ unreadMessages: ticket.unreadMessages });
};

/** "Marcar como lida": zera o contador e não deixa o badge voltar sozinho. */
export const marcarComoLida = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  await MarcarComoLidaService({ ticketId, companyId });
  return res.status(200).json({ unreadMessages: 0 });
};

/** A linha do tempo do atendimento: o que aconteceu com ele, além das mensagens. */
export const events = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const eventos = await ListTicketEventsService({ ticketId, companyId });

  return res.status(200).json(eventos);
};

export const setKanbanColumn = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { tagId } = req.body as { tagId: number | null };

  const resultado = await SetTicketStageService({
    ticketId,
    tagId: tagId === undefined || tagId === null ? null : Number(tagId),
    companyId,
    // Quem arrastou o card. Só existe neste caminho: a API externa move com o
    // token da conexão, sem pessoa por trás.
    actionUserId: Number(req.user.id) || null
  });

  return res.status(200).json({
    ...(resultado as any),
    pedirCanalDaVenda: await entrouNoFechamento(companyId, ticketId, tagId)
  });
};

/**
 * O card acabou de entrar na coluna de fechamento do funil dele? É quando a
 * tela pergunta "como a venda foi feita". Quem decide é o servidor — a coluna
 * de fechamento é do funil do TICKET, e a tela pode estar olhando outro.
 */
const entrouNoFechamento = async (
  companyId: number,
  ticketId: string | number,
  tagId: unknown
): Promise<boolean> => {
  if (tagId === undefined || tagId === null) return false;
  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "pipelineId"]
  });
  if (!ticket) return false;
  // Qualquer coluna de fechamento — o funil pode ter várias (papel 'closed').
  return colunaEhDeFechamento(Number(tagId), companyId);
};

/**
 * PUT /kanban/tickets/:ticketId/value-kind  { tipo }
 *
 * Corrige o TIPO do valor (mensalidade × pagamento único) sem relançar o
 * valor. `null` limpa. `silent` pelo mesmo motivo do canal da venda: isto não
 * é movimento na conversa.
 */
export const setValueKind = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { tipo } = req.body as { tipo: unknown };

  const normalizado = tipoDoValorDoCorpo(tipo);
  if (normalizado === undefined) {
    throw new AppError("Tipo do valor inválido.", 400);
  }

  const [afetados] = await Ticket.update(
    { valueKind: normalizado },
    { where: { id: ticketId, companyId }, silent: true }
  );
  if (!afetados) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  return res.status(200).json({ ticketId: Number(ticketId), valueKind: normalizado });
};

/**
 * PUT /kanban/tickets/:ticketId/sale-channel  { canal }
 *
 * Grava como a venda foi feita. `null` limpa. `silent`: a lista de
 * atendimentos ordena por `updatedAt`, e responder a pergunta não pode fazer
 * a conversa pular para o topo.
 */
export const setSaleChannel = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { canal } = req.body as { canal: unknown };

  if (canal !== null && !ehCanalDaVenda(canal)) {
    throw new AppError("Canal da venda inválido.", 400);
  }

  const [afetados] = await Ticket.update(
    { saleChannel: canal as string | null },
    { where: { id: ticketId, companyId }, silent: true }
  );
  if (!afetados) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  return res.status(200).json({ ticketId: Number(ticketId), saleChannel: canal });
};

/**
 * PUT /kanban/tickets/:ticketId/lead-source  { origem }
 *
 * Grava de onde o lead veio, dito à mão. `null` limpa e a tela volta a inferir
 * (referral da Meta, regra da landing, conexão da conversa).
 *
 * Não encosta no CANAL: canal é a conexão por onde a conversa entrou, um fato
 * do sistema e compartilhado por todos os tickets dela — "corrigir" o canal
 * num card mudaria o significado do campo em todos os outros.
 *
 * `silent` pela mesma razão do canal da venda: a lista de atendimentos ordena
 * por `updatedAt`, e classificar um card não pode fazer a conversa pular para
 * o topo da fila de todo mundo.
 */
export const setLeadSource = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { origem } = req.body as { origem: unknown };

  if (origem !== null && !ehOrigemDoLead(origem)) {
    throw new AppError("Origem do lead inválida.", 400);
  }

  const [afetados] = await Ticket.update(
    { leadSource: origem as string | null },
    { where: { id: ticketId, companyId }, silent: true }
  );
  if (!afetados) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  return res.status(200).json({ ticketId: Number(ticketId), leadSource: origem });
};

/**
 * PUT /kanban/tickets/:ticketId/contact-name  { nome }
 *
 * Renomeia o CONTATO do card, para quem está olhando o Kanban e viu "5511…"
 * ou o apelido que o cliente usa no WhatsApp.
 *
 * Rota própria, e não o `PUT /contacts/:id`: aquele exige o número no corpo e
 * passa pelo `CheckIsValidContact`, que vai ao WhatsApp conferir se a linha
 * existe. Renomear não precisa de nada disso, e um "salvar nome" que depende
 * da conexão estar de pé falha justamente quando mais se quer organizar o
 * quadro. O número continua só leitura — ele é a identidade do contato, e
 * trocá-lo colide com contato existente e redireciona conversa.
 */
export const setContactName = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { nome } = req.body as { nome: unknown };

  const { nome: limpo, motivo } = nomeDoContatoParaGravar(nome);
  if (!limpo) throw new AppError(motivo || "Informe o nome.", 400);

  const ticket = await Ticket.findOne({
    where: { id: ticketId, companyId },
    attributes: ["id", "contactId"]
  });
  if (!ticket) throw new AppError("ERR_NO_TICKET_FOUND", 404);

  const [afetados] = await Contact.update(
    { name: limpo },
    { where: { id: ticket.contactId, companyId } }
  );
  if (!afetados) throw new AppError("ERR_NO_CONTACT_FOUND", 404);

  // A tela do Kanban e a lista de atendimentos mostram o nome do contato: sem
  // o emit, o card só se corrige no próximo F5.
  await EmitTicketUpdate(Number(ticketId), companyId);

  return res.status(200).json({ ticketId: Number(ticketId), name: limpo });
};

/**
 * Mover ou excluir vários cards do Kanban de uma vez.
 *
 * POST /kanban/tickets/lote  { acao: "mover" | "excluir", ticketIds, tagId? }
 *
 * **Excluir em lote é de ADMIN.** O excluir de um card só (`DELETE
 * /tickets/:id`) vale para qualquer usuário logado, e a tela esconde o item
 * de quem não é admin (`ticket-options:deleteTicket`). Aqui o alcance é
 * outro — uma coluna inteira num clique — e a régua é conferida no servidor,
 * não só no botão. Mover continua sendo de todo mundo, como o arrastar.
 */
export const kanbanLote = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile, id } = req.user;
  const { acao, ticketIds, tagId } = req.body as {
    acao: AcaoEmLote;
    ticketIds: unknown;
    tagId?: number | null;
  };

  if (acao === "excluir" && profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const resultado = await AcaoEmLoteNoKanbanService({
    companyId,
    actionUserId: Number(id) || null,
    acao,
    ticketIds,
    tagId
  });

  return res.status(200).json(resultado);
};

/**
 * Origem (anúncio) e situação da conversão devolvida à Meta.
 *
 * O `ctwaClid` NÃO sai daqui: é o identificador do clique de uma pessoa real
 * num anúncio, e a tela só precisa saber se ele existe. Devolvemos o booleano.
 */
export const conversionStatus = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const referral = await TicketReferral.findOne({
    where: { ticketId, companyId }
  });

  if (!referral) {
    /*
     * Sem referral da Meta, a origem pode vir do MARCADOR de texto — a frase
     * que a landing page do cliente planta no link do WhatsApp. É a mesma
     * precedência do card do Kanban, e ela é resolvida no servidor nos dois
     * lugares: se cada tela escolhesse, um dia discordariam.
     */
    const origem = await TicketOrigin.findOne({
      where: { ticketId, companyId },
      attributes: ["plataforma", "campanha", "grupo", "palavraChave", "clickId"]
    });

    return res.status(200).json({
      fromAd: false,
      origem: origem
        ? {
            plataforma: origem.plataforma,
            campanha: origem.campanha || null,
            grupo: origem.grupo || null,
            palavraChave: origem.palavraChave || null,
            // Só o booleano: o `gclid` é o identificador do clique de uma
            // pessoa real e não sai por esta rota, como o `ctwaClid` da Meta.
            peloClique: Boolean(origem.clickId)
          }
        : null
    });
  }

  return res.status(200).json({
    fromAd: true,
    sourceId: referral.sourceId,
    sourceType: referral.sourceType,
    sourceUrl: referral.sourceUrl,
    headline: referral.headline,
    // O mesmo resumo que vai no card do Kanban, para os dois lugares
    // chamarem o anúncio pelo mesmo nome. Duas regras divergiriam, e a
    // divergência apareceria como "no card diz uma coisa e no detalhe outra".
    resumo: resumoDoAnuncio(referral),
    // Aqui, sim, o corpo inteiro: esta rota é por ticket e só é chamada
    // quando alguém abre os detalhes do card.
    body: referral.body,
    mediaType: referral.mediaType,
    hasClid: Boolean(referral.ctwaClid),
    conversionSentAt: referral.conversionSentAt,
    conversionValue: referral.conversionValue
  });
};

/**
 * Exporta a conversa do atendimento em PDF.
 * GET /tickets/:ticketId/pdf?desde=&ate=&comImagens=
 *
 * O documento é transmitido direto na resposta — nada é gravado em `public/`.
 * Por isso os cabeçalhos só são escritos DEPOIS que o serviço validou empresa,
 * ticket e período: com o corpo já em trânsito não há como devolver um erro
 * que o navegador entenda, e o usuário baixaria um PDF quebrado.
 *
 * Quem enxerga o atendimento pode exportá-lo: a régua é a mesma de ler a
 * conversa (`ShowTicketService` já confere a empresa). Uma trava a mais aqui
 * impediria o atendente de guardar a própria conversa.
 */
export const exportarPdf = async (
  req: Request,
  res: Response
): Promise<void> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { desde, ate, comImagens } = req.query as {
    desde?: string;
    ate?: string;
    comImagens?: string;
  };

  const conversa = await GerarPdfDaConversaService({
    ticketId,
    companyId,
    desde,
    ate,
    // Só o "false" explícito desliga: parâmetro ausente mantém as imagens, que
    // é o que faz o PDF valer a pena.
    comImagens: comImagens !== "false"
  });

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${conversa.nomeDoArquivo}"`
  );
  // O total vai num cabeçalho próprio para a tela poder avisar quantas
  // mensagens entraram sem precisar abrir o arquivo.
  res.setHeader("X-Total-Mensagens", String(conversa.totalDeMensagens));
  // Sem expor, o navegador esconde os dois do axios: o CORS só entrega os
  // cabeçalhos simples por padrão, e a tela ficaria sem o nome do arquivo e
  // sem a contagem.
  res.setHeader(
    "Access-Control-Expose-Headers",
    "X-Total-Mensagens, Content-Disposition"
  );

  await conversa.desenhar(res);
};

/*
 * GET /tickets/painel — o painel "Ao vivo": os atendimentos em andamento
 * repartidos por atendente.
 *
 * **Admin apenas**, mesma régua do Dashboard e dos Relatórios: ele mostra o
 * atendimento da empresa inteira, e para quem não é admin isso é exatamente o
 * que a aba Equipe esconde (o interruptor "Mostrar todos" já é
 * `tickets-manager:showall`, que só o admin tem).
 */
export const painel = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const dados = await PainelAoVivoService({ companyId });

  return res.json(dados);
};

/** Conversas sem resposta que não estão com o agente — as do usuário e as sem dono. */
export const semResposta = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id } = req.user;
  const dados = await ConversasSemRespostaService(Number(companyId), Number(id));
  return res.json(dados);
};

export const kanban = async (req: Request, res: Response): Promise<Response> => {
  const {
    pageNumber,
    status,
    date,
    updatedAt,
    searchParam,
    showAll,
    queueIds: queueIdsStringified,
    tags: tagIdsStringified,
    users: userIdsStringified,
    withUnreadMessages
  } = req.query as IndexQuery;


  const userId = req.user.id;
  const { companyId } = req.user;

  let queueIds: number[] = [];
  let tagsIds: number[] = [];
  let usersIds: number[] = [];

  if (queueIdsStringified) {
    queueIds = JSON.parse(queueIdsStringified);
  }

  if (tagIdsStringified) {
    tagsIds = JSON.parse(tagIdsStringified);
  }

  if (userIdsStringified) {
    usersIds = JSON.parse(userIdsStringified);
  }

  /*
   * O PERÍODO do quadro — "puxar só os leads deste mês".
   *
   * Quem resolve o atalho (`hoje`, `7d`, `mes`...) é o SERVIDOR, e não a tela:
   * o dia civil que vale é o do Brasil, e o navegador de quem olha pode estar
   * em outro fuso — ou com o relógio errado. É a mesma decisão já tomada na
   * API dos Relatórios, e o helper é o mesmo.
   *
   * **Sem período pedido, nada é filtrado.** O `resolverPeriodo` cai em "30
   * dias" quando não recebe nada, e aqui isso truncaria o quadro de todas as
   * empresas no dia do deploy — o lojista leria "meus leads sumiram". Por isso
   * ele só é chamado quando alguém pediu; `periodo=tudo` continua sendo o jeito
   * de dizer "o quadro inteiro" com todas as letras.
   */
  const q = req.query as any;
  const pediuPeriodo =
    (typeof q.periodo === "string" && q.periodo !== "") ||
    (typeof q.dateFrom === "string" && q.dateFrom !== "") ||
    (typeof q.dateTo === "string" && q.dateTo !== "");

  let periodo: { atalho: string | null; dateFrom?: string; dateTo?: string } = {
    atalho: null
  };

  if (pediuPeriodo) {
    try {
      periodo = resolverPeriodo(q) as any;
    } catch (err: any) {
      // O motivo vai para a tela com a lista de opções dentro. Um 400 mudo
      // faria a pessoa achar que o filtro está quebrado, quando o que houve foi
      // uma data no formato errado — e `2026/09/01` é o erro mais comum.
      throw new AppError(err?.message || "período inválido", 400);
    }
  }

  // Qual data o período corta. Lista FECHADA: valor de fora cai no padrão, e
  // não vira nome de coluna — isto entra numa consulta.
  const campoDeData =
    q.campoDeData === "movimentacao" ? "movimentacao" : "criacao";

  /*
   * `ticketIds=[1,2,3]`: só esses cards, para a atualização em tempo real.
   * Teto de 100 — acima disso a tela pede o quadro inteiro, que é o que ela
   * já faz no socket que reconecta. Lista que não é de inteiros é 400: cair
   * no quadro inteiro em silêncio devolveria 3,8 MB a quem pediu um card.
   */
  let ticketIds: number[] | undefined;
  if (typeof q.ticketIds === "string" && q.ticketIds !== "") {
    let lista: unknown;
    try {
      lista = JSON.parse(q.ticketIds);
    } catch {
      lista = null;
    }
    if (
      !Array.isArray(lista) ||
      lista.length === 0 ||
      lista.length > 100 ||
      !lista.every(n => Number.isInteger(n) && n > 0)
    ) {
      throw new AppError("ticketIds deve ser uma lista de 1 a 100 ids", 400);
    }
    ticketIds = lista as number[];
  }

  const { tickets, count, hasMore } = await ListTicketsServiceKanban({
    searchParam,
    tags: tagsIds,
    users: usersIds,
    pageNumber,
    status,
    date,
    updatedAt,
    // "Ver tudo" é do admin e de quem tem "Ver todas as conversas" no
    // cadastro. Quem decide é o servidor: sem isto qualquer atendente pedia o
    // quadro inteiro. O campo é lido do banco, e não do token, para valer na
    // hora em que o admin liga — o token dura 8 h.
    showAll: (await usuarioVeTodas(req.user)) ? showAll : "false",
    userId,
    queueIds,
    withUnreadMessages,
    companyId,
    // Qual funil o quadro está mostrando. Ausente cai no padrão da empresa,
    // que é o que mantém a chamada antiga devolvendo o mesmo de sempre.
    pipelineId: Number((req.query as any).pipelineId) || null,
    dateFrom: periodo.dateFrom,
    dateTo: periodo.dateTo,
    campoDeData,
    ticketIds
  });

  /*
   * O período que VALEU volta na resposta. É com ele que a faixa da tela
   * escreve "mostrando os leads que entraram de 01/09 a 25/09" — e ela precisa
   * das datas RESOLVIDAS, que só o servidor conhece. Sem isso a tela teria de
   * recalcular o atalho no fuso do navegador, que é exatamente o cálculo que
   * este endpoint existe para não deixar acontecer.
   */
  return res.status(200).json({
    tickets,
    count,
    hasMore,
    periodo: {
      atalho: periodo.atalho,
      de: periodo.dateFrom ?? null,
      ate: periodo.dateTo ?? null,
      campo: campoDeData
    }
  });
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const contact = await ShowTicketService(ticketId, companyId);
  // Participante (2026-12-04): a conversa do Kanban também não trava o campo.
  if ((contact as any)?.id && req.user?.id) {
    (contact as any).setDataValue?.(
      "participando",
      await ehParticipante((contact as any).id, req.user.id)
    );
  }
  return res.status(200).json(contact);
};

export const showFromUUID = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { uuid } = req.params;
  const { companyId } = req.user;

  // A empresa vem do TOKEN, nunca da URL: sem ela a busca por uuid alcançava
  // o atendimento de qualquer cliente do CRM.
  const ticket: Ticket = await ShowTicketUUIDService(uuid, companyId);

  // Participante (2026-12-04): a tela não o barra pela fila, e o campo de
  // resposta não trava pela "trava do dono".
  if (ticket?.id && req.user?.id) {
    (ticket as any).setDataValue?.(
      "participando",
      await ehParticipante(ticket.id, req.user.id)
    );
  }

  return res.status(200).json(ticket);
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const ticketData: TicketData = req.body;
  const { companyId, id, profile } = req.user;

  // Atendimento com dono não é puxado por outro atendente (só admin repassa).
  await TravaDeDonoDoTicketService({
    ticketId,
    companyId,
    actionUserId: id,
    actionProfile: profile,
    novoUserId: ticketData.userId
  });

  /*
   * `enviarSaudacao` é opção DA REQUISIÇÃO, não campo do atendimento — por
   * isso sai do corpo aqui e viaja ao lado do `actionUserId`, em vez de entrar
   * no `ticketData` (que é despejado no `ticket.update`). Só os três botões
   * Aceitar do painel a mandam; ver a bandeira no `UpdateTicketService`.
   */
  const { enviarSaudacao, moverParaFechamento } = req.body as {
    enviarSaudacao?: boolean;
    moverParaFechamento?: unknown;
  };

  await ValidarDestinoDoTicketService({
    companyId,
    whatsappId: ticketData.whatsappId,
    queueId: ticketData.queueId,
    userId: ticketData.userId
  });

  /*
   * Finalizar com o card na raia "Em aberto" (sem coluna no Kanban) é recusado
   * quando a empresa liga `bloquearFinalizarEmAberto`. Aqui e não no
   * `UpdateTicketService`: a trava é para quem aperta o botão — o fechamento
   * automático, a automação e os scripts não passam por este controller. A
   * tela já pergunta antes; isto é o guarda para aba com bundle antigo.
   */
  if (ticketData.status === "closed") {
    const trava = await TravaDaRaiaAoFinalizarService({ companyId, ticketId });
    if (trava) throw new AppError("ERR_TICKET_IN_OPEN_LANE", 400);
  }

  const { ticket } = await UpdateTicketService({
    ticketData,
    ticketId,
    companyId,
    actionUserId: id,
    saudacaoAoAceitar: enviarSaudacao === true,
    // A caixa do modal de finalizar. Só booleano conta; o resto vale como
    // ausente (regra antiga: só o GANHO move).
    moverParaFechamento:
      typeof moverParaFechamento === "boolean" ? moverParaFechamento : undefined
  });


  return res.status(200).json(ticket);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  await ShowTicketService(ticketId, companyId);

  const ticket = await DeleteTicketService(ticketId);

  const io = getIO();
  io.to(ticketId)
    .to(`company-${companyId}-${ticket.status}`)
    .to(`company-${companyId}-notification`)
    .to(salaDeFila(ticket.companyId, ticket.queueId, ticket.status))
    .to(salaDeFila(ticket.companyId, ticket.queueId, "notification"))
    .emit(`company-${companyId}-ticket`, {
      action: "delete",
      ticketId: +ticketId
    });

  return res.status(200).json({ message: "ticket deleted" });
};
