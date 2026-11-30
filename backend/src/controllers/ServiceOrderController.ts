import * as Yup from "yup";
import { Request, Response } from "express";
import fs from "fs";
import AppError from "../errors/AppError";

import CreateServiceOrderService from "../services/ServiceOrderServices/CreateServiceOrderService";
import ListServiceOrdersService from "../services/ServiceOrderServices/ListServiceOrdersService";
import ListServiceOrderBoardService from "../services/ServiceOrderServices/ListServiceOrderBoardService";
import ShowServiceOrderService from "../services/ServiceOrderServices/ShowServiceOrderService";
import PendenciasDaNfseService from "../services/ServiceOrderServices/PendenciasDaNfseService";
import UpdateServiceOrderService from "../services/ServiceOrderServices/UpdateServiceOrderService";
import DeleteServiceOrderService from "../services/ServiceOrderServices/DeleteServiceOrderService";
import GenerateServiceOrderPdfService from "../services/ServiceOrderServices/GenerateServiceOrderPdfService";
import SendServiceOrderPdfService from "../services/ServiceOrderServices/SendServiceOrderPdfService";
import {
  ShowServiceOrderTemplateService,
  UpdateServiceOrderTemplateService
} from "../services/ServiceOrderServices/ServiceOrderTemplateSettings";
import { NOMES_DAS_VARIAVEIS } from "../services/ServiceOrderServices/valoresDaOs";
import CriarTemplateDaOsService from "../services/ServiceOrderServices/CriarTemplateDaOsService";
import StatusDoTemplateDaOsService from "../services/ServiceOrderServices/StatusDoTemplateDaOsService";
import CriarTemplateFollowupService from "../services/ServiceOrderServices/CriarTemplateFollowupService";
import RegistrarEntregaService from "../services/ServiceOrderServices/RegistrarEntregaService";
import CriarTemplateDoLembreteService, {
  SUGESTOES as SUGESTOES_DE_LEMBRETE
} from "../services/ServiceOrderServices/CriarTemplateDoLembreteService";
import {
  ShowLembretesService,
  UpdateLembretesService,
  faltasNaEntrada
} from "../services/ServiceOrderServices/lembretesDaOs";
import StatusDoTemplateFollowupService from "../services/ServiceOrderServices/StatusDoTemplateFollowupService";
import {
  ShowFollowupPosVendaService,
  UpdateFollowupPosVendaService,
  NOME_SUGERIDO_FOLLOWUP,
  CORPO_PADRAO_FOLLOWUP,
  VARIAVEIS_PADRAO_FOLLOWUP,
  DIAS_PADRAO
} from "../services/ServiceOrderServices/followupPosVenda";
import {
  CORPO_PADRAO,
  NOME_SUGERIDO,
  VARIAVEIS_PADRAO
} from "../helpers/templateDaOs";
import { SERVICE_ORDER_STATUSES } from "../services/ServiceOrderServices/serviceOrderStatus";
import {
  ShowServiceOrderNotificationsService,
  UpdateServiceOrderNotificationsService
} from "../services/ServiceOrderServices/ServiceOrderNotificationSettings";
import { NOTIFICATION_VARIABLES } from "../services/ServiceOrderServices/serviceOrderNotifications";
import {
  ShowServiceOrderLogoService,
  SaveServiceOrderLogoService,
  RemoveServiceOrderLogoService,
  ShowServiceOrderColorService,
  SaveServiceOrderColorService
} from "../services/ServiceOrderServices/ServiceOrderLogoService";
import { COR_PADRAO_DA_OS } from "../helpers/corDaOs";
import {
  RemoverFotoDaApresentacaoService,
  SalvarFotoDaApresentacaoService,
  SalvarTextosDaApresentacaoService,
  ShowApresentacaoService
} from "../services/ServiceOrderServices/ApresentacaoDaLojaService";
import {
  GerarTokenDaTvService,
  ObterTokenDaTvService,
  RevogarTokenDaTvService
} from "../services/ServiceOrderServices/PainelTvDaOsService";
import {
  termoParaTela,
  salvarTermoDeGarantia
} from "../services/ServiceOrderServices/serviceOrderChecklist";
import {
  opcoesDoPdfDaOs,
  salvarOpcoesDoPdfDaOs
} from "../services/ServiceOrderServices/pdfDaOsOpcoes";

type IndexQuery = {
  searchParam?: string;
  status?: string;
  contactId?: string;
  ticketId?: string;
  dateFrom?: string;
  dateTo?: string;
  emAndamento?: string;
  aguardandoPeca?: string;
  tipo?: string;
  tecnicoId?: string;
  prazo?: string;
  pageNumber?: string;
};

const itemSchema = Yup.object().shape({
  description: Yup.string().required(),
  type: Yup.string(),
  quantity: Yup.number(),
  unitPrice: Yup.number()
});

// GET /service-orders/board — as O.S. agrupadas por status (quadro Kanban).
//
// Mover um cartao NAO passa por aqui: usa o "PUT /service-orders/:id" de
// sempre, com { status }. E o UpdateServiceOrderService que carimba o
// historico, marca approvedAt/closedAt e dispara o aviso ao cliente — uma
// segunda implementacao da troca de status faria o quadro e a tela de edicao
// se comportarem diferente, e a diferenca seria silenciosa.
export const board = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {
    searchParam,
    contactId,
    dateFrom,
    dateTo,
    aguardandoPeca,
    tipo,
    tecnicoId,
    prazo
  } = req.query as IndexQuery;

  const resultado = await ListServiceOrderBoardService({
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

  return res.json(resultado);
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const {
    searchParam,
    status,
    contactId,
    ticketId,
    dateFrom,
    dateTo,
    emAndamento,
    aguardandoPeca,
    tipo,
    tecnicoId,
    prazo,
    pageNumber
  } = req.query as IndexQuery;

  const { serviceOrders, count, hasMore } = await ListServiceOrdersService({
    companyId,
    searchParam,
    status,
    contactId,
    ticketId,
    dateFrom,
    dateTo,
    emAndamento,
    aguardandoPeca,
    tipo,
    tecnicoId,
    prazo,
    pageNumber
  });

  return res.json({ serviceOrders, count, hasMore });
};

export const statuses = async (
  _req: Request,
  res: Response
): Promise<Response> => {
  return res.json(SERVICE_ORDER_STATUSES);
};

export const notifications = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const config = await ShowServiceOrderNotificationsService(companyId);

  return res.json({ notifications: config, variables: NOTIFICATION_VARIABLES });
};

export const updateNotifications = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Configuração vale para a empresa toda — mesma régua do resto de Settings.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const config = await UpdateServiceOrderNotificationsService(
    companyId,
    req.body?.notifications
  );

  return res.json({ notifications: config, variables: NOTIFICATION_VARIABLES });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;

  const schema = Yup.object().shape({
    customerName: Yup.string(),
    ticketId: Yup.number().nullable(),
    // `nullable` porque o modal manda `contactId: null` quando ninguém escolheu
    // contato — que é o caso da O.S. do balcão. Sem isso o Yup recusaria a
    // criação com "must be a `number` type", e o sintoma seria "não consigo mais
    // salvar O.S.".
    contactId: Yup.number().nullable(),
    reportedIssue: Yup.string(),
    items: Yup.array().of(itemSchema)
  });

  try {
    await schema.validate(req.body);
  } catch (err) {
    throw new AppError(err.message);
  }

  // Entrada completa (opção da empresa): só a O.S. criada pela tela.
  const { equipe } = await ShowLembretesService(companyId);
  if (equipe.exigirEntradaCompleta) {
    const faltas = faltasNaEntrada(req.body);
    if (faltas.length) {
      throw new AppError(`Para abrir a O.S., preencha: ${faltas.join(", ")}.`, 400);
    }
  }

  const serviceOrder = await CreateServiceOrderService({
    ...req.body,
    companyId,
    userId: +userId
  });

  return res.status(200).json(serviceOrder);
};

export const show = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const serviceOrder = await ShowServiceOrderService(id, companyId);

  return res.status(200).json(serviceOrder);
};

/** GET /service-orders/:id/nfse — o que falta para a NFS-e desta O.S. */
export const nfse = async (req: Request, res: Response): Promise<Response> => {
  return res
    .status(200)
    .json(await PendenciasDaNfseService(req.params.id, req.user.companyId));
};

export const update = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId, id: userId } = req.user;

  const schema = Yup.object().shape({
    status: Yup.string(),
    items: Yup.array().of(itemSchema)
  });

  try {
    await schema.validate(req.body);
  } catch (err) {
    throw new AppError(err.message);
  }

  const serviceOrder = await UpdateServiceOrderService({
    ...req.body,
    id,
    companyId,
    userId: +userId
  });

  return res.status(200).json(serviceOrder);
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { id } = req.params;
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await DeleteServiceOrderService(id, companyId);

  return res.status(200).json({ message: "Ordem de serviço removida" });
};

export const pdf = async (req: Request, res: Response): Promise<void> => {
  const { id } = req.params;
  const { companyId } = req.user;

  const { filePath, fileName } = await GenerateServiceOrderPdfService(
    id,
    companyId
  );

  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `inline; filename="${fileName}"`);

  const stream = fs.createReadStream(filePath);
  stream.pipe(res);
};

/**
 * Manda a O.S. ao cliente.
 *
 * **Responde 200 mesmo quando não deu**, com `{ ok: false, motivo, mensagem,
 * link }`, e isso é deliberado: os casos que não são erro de programa — a
 * janela de 24h fechada, o telefone pela metade — pedem uma AÇÃO de quem
 * clicou, e a ação costuma ser copiar o link público da O.S. Um `AppError`
 * viraria um toast de dois segundos com uma URL longa dentro, impossível de
 * copiar, e foi assim que o `ERR_SERVICE_ORDER_NO_TICKET_TO_SEND` cru chegou à
 * tela por dois meses.
 *
 * Falha de verdade (a Meta recusando o envio) continua lançando lá de dentro,
 * já com a frase traduzida pelo `motivoDaFalhaNoEnvio`.
 */
export const send = async (req: Request, res: Response): Promise<Response> => {
  const { id } = req.params;
  const { companyId } = req.user;
  const { ticketId, body } = req.body;

  const resultado = await SendServiceOrderPdfService({
    id,
    companyId,
    ticketId,
    body
  });

  return res.status(200).json({
    ...resultado,
    message: resultado.ok ? "Ordem de serviço enviada" : resultado.mensagem
  });
};

/**
 * Cria o template da O.S. na WABA da loja, e ja aponta a configuracao para ele.
 *
 * Fica no CRM, e nao "no painel da Meta", porque este e o unico passo entre a
 * loja e conseguir mandar a O.S. para quem nao escreveu nas ultimas 24h. Pedir ao
 * lojista que entenda `header_handle`, categoria e exemplo de variavel no
 * Gerenciador, no meio do balcao, e pedir que ele desista.
 */
export const criarTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Cria um artefato na conta da Meta do cliente e mexe na configuracao da
  // empresa. Mesma regua dos Avisos e da logo.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { whatsappId, nome, corpo, variaveis } = req.body || {};

  const criado = await CriarTemplateDaOsService({
    companyId,
    whatsappId,
    nome: nome || NOME_SUGERIDO,
    corpo: corpo || CORPO_PADRAO,
    variaveis: Array.isArray(variaveis) ? variaveis : VARIAVEIS_PADRAO
  });

  return res.json({ ...criado, variables: NOMES_DAS_VARIAVEIS });
};

// ---- Entrega ao cliente (checklist de acessórios + 2ª conferência) ----

export const registrarEntrega = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: userId } = req.user;
  const { acessorios, conferidoPorId } = req.body || {};
  const os = await RegistrarEntregaService({
    id: req.params.id,
    companyId,
    userId: Number(userId),
    acessorios,
    conferidoPorId
  });
  return res.json(os);
};

// ---- Régua de lembretes (orçamento, retirada, abandono) ----

export const lembretes = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const config = await ShowLembretesService(companyId);

  // Em que pé cada template está na Meta — só quando há nome, e nunca lança.
  const situacao = async (t: { name: string; languageCode: string } | null) =>
    t?.name ? StatusDoTemplateFollowupService(companyId, t as any) : null;
  const [orcamento, retirada] = await Promise.all([
    situacao(config.orcamento.template),
    situacao(config.retirada.template)
  ]);

  return res.json({
    config,
    statusNaMeta: { orcamento, retirada },
    variables: NOMES_DAS_VARIAVEIS,
    sugestoes: SUGESTOES_DE_LEMBRETE
  });
};

export const updateLembretes = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  // Manda mensagem ao cliente da loja toda — mesma régua dos Avisos.
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
  const config = await UpdateLembretesService(companyId, req.body?.config);
  return res.json({ config });
};

export const criarTemplateDoLembrete = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
  const { regra, nome, corpo, variaveis } = req.body || {};
  const criado = await CriarTemplateDoLembreteService({ companyId, regra, nome, corpo, variaveis });
  return res.json(criado);
};

// ---- Follow-up pós-venda (mensagem N dias após finalizar) ----

export const followupTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const config = await ShowFollowupPosVendaService(companyId);

  // Em que pé o template está na Meta — só quando há nome, e nunca lança.
  const statusNaMeta = config.name
    ? await StatusDoTemplateFollowupService(companyId, config)
    : null;

  return res.json({
    config,
    statusNaMeta,
    variables: NOMES_DAS_VARIAVEIS,
    padroes: {
      dias: DIAS_PADRAO,
      nome: NOME_SUGERIDO_FOLLOWUP,
      corpo: CORPO_PADRAO_FOLLOWUP,
      variaveis: VARIAVEIS_PADRAO_FOLLOWUP
    }
  });
};

export const updateFollowupTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Manda mensagem ao cliente da loja toda — mesma régua dos Avisos.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const config = await UpdateFollowupPosVendaService(companyId, req.body?.config);

  return res.json({ config, variables: NOMES_DAS_VARIAVEIS });
};

export const criarFollowupTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const { nome, corpo, variaveis, dias } = req.body || {};

  const criado = await CriarTemplateFollowupService({
    companyId,
    nome: nome || NOME_SUGERIDO_FOLLOWUP,
    corpo: corpo || CORPO_PADRAO_FOLLOWUP,
    variaveis: Array.isArray(variaveis) ? variaveis : VARIAVEIS_PADRAO_FOLLOWUP,
    dias
  });

  return res.json({ ...criado, variables: NOMES_DAS_VARIAVEIS });
};

export const template = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const config = await ShowServiceOrderTemplateService(companyId);

  /*
   * Em que pe o template configurado esta na Meta. E o que faz a tela dizer
   * "em analise, espere" em vez de oferecer criar de novo um template que ja
   * existe — e a criacao repetida falha, porque o nome ja esta em uso. So vale
   * perguntar quando ha nome; e a consulta nunca lanca (sem resposta,
   * `desconhecido`).
   */
  const statusNaMeta = config.name
    ? await StatusDoTemplateDaOsService(companyId, config)
    : null;

  /*
   * Os padroes vao junto para a tela poder nascer PREENCHIDA — nome sugerido,
   * corpo pronto e as duas variaveis mapeadas. Um formulario em branco pedindo o
   * texto de um template com header de documento e um formulario que ninguem
   * completa.
   */
  return res.json({
    template: config,
    statusNaMeta,
    variables: NOMES_DAS_VARIAVEIS,
    padroes: {
      nome: NOME_SUGERIDO,
      corpo: CORPO_PADRAO,
      variaveis: VARIAVEIS_PADRAO
    }
  });
};

export const updateTemplate = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Configuração vale para a empresa toda — mesma régua dos Avisos.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const config = await UpdateServiceOrderTemplateService(
    companyId,
    req.body?.template
  );

  return res.json({ template: config, variables: NOMES_DAS_VARIAVEIS });
};

export const logo = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;

  const result = await ShowServiceOrderLogoService(companyId);

  return res.status(200).json(result);
};

export const uploadLogo = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // A logo vale para a empresa toda — mesma régua dos Avisos.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const result = await SaveServiceOrderLogoService(
    companyId,
    req.file as Express.Multer.File
  );

  return res.status(200).json(result);
};

export const removeLogo = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  await RemoveServiceOrderLogoService(companyId);

  return res.status(200).json({ fileName: null });
};

// Cor da marca no PDF. `color` nulo = o roxo padrão, que vai em `padrao`
// para a tela mostrar sem cravar o hex dela.
export const color = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const cor = await ShowServiceOrderColorService(companyId);
  return res.status(200).json({ color: cor, padrao: COR_PADRAO_DA_OS });
};

export const saveColor = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;

  // Vale para a empresa toda — mesma régua da logo e dos Avisos.
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  const cor = await SaveServiceOrderColorService(companyId, req.body?.color);
  return res.status(200).json({ color: cor, padrao: COR_PADRAO_DA_OS });
};

const FOTOS_ACEITAS = ["image/jpeg", "image/jpg", "image/png", "image/webp"];
const FOTO_MAX_BYTES = 5 * 1024 * 1024;

export const uploadPhoto = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const file = req.file as Express.Multer.File | undefined;

  if (!file) {
    throw new AppError("ERR_NO_FILE", 400);
  }

  const apagar = () => {
    try {
      fs.unlinkSync(file.path);
    } catch (err) {
      // arquivo órfão não justifica outro erro
    }
  };

  if (!FOTOS_ACEITAS.includes(file.mimetype)) {
    apagar();
    throw new AppError("Envie a foto em JPG, PNG ou WebP.", 400);
  }

  if (file.size > FOTO_MAX_BYTES) {
    apagar();
    throw new AppError("A foto passa de 5 MB.", 400);
  }

  return res.status(200).json({ fileName: file.filename });
};

// Termo de garantia impresso no PDF e na página pública da O.S. Ler é de todos
// (a tela mostra); gravar é de admin — vale para a empresa toda, mesma régua
// da logo, da cor e dos Avisos.
export const terms = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.status(200).json(await termoParaTela(companyId));
};

export const saveTerms = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { texto, imprimir } = req.body || {};
  return res
    .status(200)
    .json(await salvarTermoDeGarantia(companyId, { texto, imprimir }));
};

/*
 * Opções do PDF da O.S. (hoje: folha única A4). Ler é livre para quem vê as
 * O.S.; mudar vale para a empresa toda, então é de admin — mesma régua do termo.
 */
export const pdfOptions = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.status(200).json(await opcoesDoPdfDaOs(companyId));
};

export const savePdfOptions = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  const { folhaUnica } = req.body || {};
  return res.status(200).json(await salvarOpcoesDoPdfDaOs(companyId, { folhaUnica }));
};

/*
 * Link do Modo TV (painel das O.S. para a TV da bancada). Ver, gerar e revogar
 * são de ADMIN: o link dá acesso sem login à lista de O.S. em andamento, e quem
 * o tem pode deixá-lo aberto em qualquer tela.
 */
const exigirAdmin = (profile: string) => {
  if (profile !== "admin") throw new AppError("ERR_NO_PERMISSION", 403);
};

export const tvLink = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, profile } = req.user;
  exigirAdmin(profile);
  return res.json({ token: await ObterTokenDaTvService(companyId) });
};

export const gerarTvLink = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  exigirAdmin(profile);
  return res.json({ token: await GerarTokenDaTvService(companyId) });
};

export const revogarTvLink = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  exigirAdmin(profile);
  await RevogarTokenDaTvService(companyId);
  return res.json({ token: null });
};

/*
 * Apresentação da loja na O.S. (fachada, foto do responsável e texto). Ler é
 * de qualquer logado (a tela mostra a prévia); gravar é de admin, a mesma
 * régua da logo.
 */
export const apresentacao = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  return res.json(await ShowApresentacaoService(companyId));
};

export const salvarApresentacao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  exigirAdmin(profile);
  return res.json(await SalvarTextosDaApresentacaoService(companyId, req.body));
};

export const salvarFotoDaApresentacao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  if (profile !== "admin") {
    // O multer já gravou o arquivo: sem isso a recusa o deixaria largado.
    try {
      if (req.file?.path && fs.existsSync(req.file.path)) fs.unlinkSync(req.file.path);
    } catch (e) {
      /* nada */
    }
    throw new AppError("ERR_NO_PERMISSION", 403);
  }
  return res.json(
    await SalvarFotoDaApresentacaoService(
      companyId,
      req.params.tipo,
      req.file as Express.Multer.File
    )
  );
};

export const removerFotoDaApresentacao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId, profile } = req.user;
  exigirAdmin(profile);
  return res.json(await RemoverFotoDaApresentacaoService(companyId, req.params.tipo));
};
