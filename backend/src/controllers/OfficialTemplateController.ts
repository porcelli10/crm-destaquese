import { Request, Response } from "express";
import { Op } from "sequelize";
import axios from "axios";
import path from "path";
import AppError from "../errors/AppError";
import Whatsapp from "../models/Whatsapp";
import ShowTicketService from "../services/TicketServices/ShowTicketService";
import SendTemplateMessageOfficial from "../services/WABAServices/SendTemplateMessageOfficial";
import {
  listOfficialTemplates,
  createOfficialTemplate
} from "../services/WABAServices/whatsappOfficialApi";
import SendTemplateMessageIaSolution from "../services/IaSolutionServices/SendTemplateMessageIaSolution";
import {
  listIaSolutionTemplates,
  syncIaSolutionTemplates,
  createIaSolutionTemplate
} from "../services/IaSolutionServices/iaSolutionApi";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../services/TemplateServices/EnviarTemplatePeloCanal";
import CreateOrUpdateContactService from "../services/ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../services/TicketServices/FindOrCreateTicketService";
import AssumirTicketAoEnviarTemplateService from "../services/TicketServices/AssumirTicketAoEnviarTemplateService";
import {
  montarComponentesDoCorpo,
  renderizarCorpo
} from "../helpers/variaveisDeTemplate";
import numeroDeDestino from "../helpers/numeroDeDestinoDoTemplate";
import { AUTOR_IA, autorUsuario } from "../helpers/autorDaMensagem";
import { logger } from "../utils/logger";
import TemplateMedia from "../models/TemplateMedia";
import { motivoDaRecusaDoTemplate } from "../helpers/motivoDaRecusaDoTemplate";
import PrepararCarrosselService from "../services/TemplateServices/PrepararCarrosselService";
import uploadDeAmostraDoTemplate from "../services/WABAServices/uploadDeAmostraDoTemplate";
import {
  erroDoArquivoDeCabecalho,
  formatoDoMime,
  type FormatoDeMidia
} from "../helpers/cabecalhoDeMidiaDoTemplate";

/*
 * Canais que suportam message template.
 *
 * A lista e o envio saem de TemplateServices/EnviarTemplatePeloCanal, a
 * implementacao unica. Aqui ficava a copia original das duas coisas; a
 * segunda nasceu no ExecuteAutomationActionsService e ja divergia — so esta
 * conhecia a lista, entao automacao apontada para uma conexao sem template
 * caia no sender oficial e falhava com erro de token, longe da causa.
 */
const TEMPLATE_CHANNELS = CANAIS_COM_TEMPLATE;

/*
 * O que a listagem devolve depende de quem pergunta.
 *
 * Quem vai ENVIAR (o modal do atendimento, o disparo para número novo, o
 * seletor do funil) só tem o que fazer com os aprovados — os outros a Meta
 * recusa —, e é isso que as rotas sempre devolveram. A tela de Templates
 * pergunta outra coisa: "em que pé está cada modelo?", e para ela o pendente e
 * o reprovado (com o motivo) são justamente o que interessa. `?situacao=todas`
 * é como ela pede; sem o parâmetro, vale o de sempre, para nenhum chamador
 * antigo passar a receber template que não pode enviar.
 */
const filtrarPorSituacao = (templates: any[], situacao: unknown): any[] =>
  String(situacao || "") === "todas"
    ? templates
    : templates.filter((t: any) => t.status === "APPROVED");

/**
 * Lista os templates de uma conexão de acordo com o canal (official via Graph
 * API da Meta; iasolution via Hub). Retorna sempre no formato do CRM.
 */
const listTemplatesByChannel = async (whatsapp: Whatsapp): Promise<any[]> => {
  if (whatsapp.channel === "iasolution") {
    return listIaSolutionTemplates(whatsapp);
  }
  return listOfficialTemplates(whatsapp);
};

/**
 * Lista as conexões oficiais da empresa já com o número de telefone real
 * (display_phone_number), buscado na Graph API. Não retorna o token.
 * GET /official-connections
 */
export const connections = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { companyId } = req.user;

  const list = await Whatsapp.findAll({
    where: { companyId, channel: { [Op.in]: TEMPLATE_CHANNELS } },
    attributes: [
      "id",
      "name",
      "channel",
      "officialPhoneNumberId",
      "officialApiVersion",
      "officialAccessToken"
    ]
  });

  const result = await Promise.all(
    list.map(async (w: any) => {
      // iasolution: não há Graph API nem número armazenado; mostra só o nome.
      if (w.channel === "iasolution") {
        return {
          id: w.id,
          name: w.name,
          channel: w.channel,
          displayPhoneNumber: null
        };
      }

      let displayPhoneNumber: string | null = null;
      try {
        const ver = w.officialApiVersion || "v21.0";
        const { data } = await axios.get(
          `https://graph.facebook.com/${ver}/${w.officialPhoneNumberId}`,
          {
            params: { fields: "display_phone_number,verified_name" },
            headers: { Authorization: `Bearer ${w.officialAccessToken}` },
            timeout: 10000
          }
        );
        displayPhoneNumber = data?.display_phone_number || null;
      } catch (err) {
        // token pode estar expirado; cai no fallback (sem número)
      }
      return {
        id: w.id,
        name: w.name,
        channel: w.channel,
        displayPhoneNumber
      };
    })
  );

  return res.json(result);
};

/**
 * Lista os message templates da conexão informada — os aprovados por padrão,
 * todos com `?situacao=todas`.
 * GET /official-templates/:whatsappId
 */
export const index = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const whatsapp = await Whatsapp.findByPk(whatsappId);

  if (!whatsapp || whatsapp.companyId !== companyId) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (!TEMPLATE_CHANNELS.includes(whatsapp.channel)) {
    throw new AppError("Conexão não suporta envio de templates", 400);
  }

  try {
    const templates = await listTemplatesByChannel(whatsapp);
    return res.json(filtrarPorSituacao(templates, req.query.situacao));
  } catch (err: any) {
    throw new AppError(
      err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        "Não foi possível carregar os templates"
    );
  }
};

/**
 * Sobe a AMOSTRA do cabeçalho (foto, vídeo ou PDF) e devolve o handle da Meta.
 *
 * Passo obrigatório e separado da criação: a Meta exige que o arquivo suba pela
 * Resumable Upload API ANTES, e o que entra no template é o handle. O arquivo
 * fica em `public/` porque é ele também que o ENVIO usa depois — ver a migration
 * `create-template-media`.
 *
 * POST /official-templates/upload-sample  (multipart, campo `file`)
 */
export const uploadSample = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const arquivo = (req as any).file;

  // Validação ANTES de falar com a Meta: tipo errado e arquivo grande voltam da
  // Graph API como erro genérico, depois de o upload inteiro ter subido.
  const erro = erroDoArquivoDeCabecalho(arquivo);
  if (erro) throw new AppError(erro, 400);

  const formato = formatoDoMime(arquivo.mimetype) as FormatoDeMidia;
  const handle = await uploadDeAmostraDoTemplate({
    caminho: arquivo.path,
    mimetype: arquivo.mimetype,
    tamanho: arquivo.size
  });

  // `fileName` viaja de volta para a criação gravar a mídia do envio.
  return res.json({ handle, format: formato, fileName: arquivo.filename });
};

/**
 * Cria um novo template na conexão (apenas iaSolution: o Hub cria na Meta e já
 * sincroniza localmente). O template nasce PENDING até a aprovação da Meta.
 * POST /official-templates/create
 * body: { whatsappId, name, category, language, components }
 */
export const create = async (req: Request, res: Response): Promise<Response> => {
  const { companyId } = req.user;
  const { whatsappId, name, category, language, components } = req.body;

  if (!whatsappId || !name || !category || !language || !components?.length) {
    throw new AppError(
      "whatsappId, name, category, language e components são obrigatórios",
      400
    );
  }

  const whatsapp = await Whatsapp.findByPk(whatsappId);

  if (!whatsapp || whatsapp.companyId !== companyId) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (!TEMPLATE_CHANNELS.includes(whatsapp.channel)) {
    throw new AppError("Conexão não suporta criação de templates", 400);
  }

  // Template pertence à WABA, não ao número. Sem o id da conta o POST iria para
  // /undefined/message_templates e voltaria um erro da Meta sem relação com a causa.
  if (whatsapp.channel === "official" && !whatsapp.officialWabaId) {
    throw new AppError(
      "A conexão oficial não tem o id da conta do WhatsApp (WABA) gravado. Reconecte a conexão pelo Facebook para criar templates.",
      400
    );
  }

  try {
    const createTemplate =
      whatsapp.channel === "iasolution"
        ? createIaSolutionTemplate
        : createOfficialTemplate;

    const template = await createTemplate({
      whatsapp,
      name,
      category,
      language,
      components
    });

    // Cabeçalho de mídia: guarda o arquivo que subiu como amostra para o ENVIO
    // reusá-lo. Sem isto o template nasce aprovado e NÃO SAI — a Meta recusa
    // template com cabeçalho de mídia enviado sem o parâmetro do header, e a
    // amostra não é recuperável da Meta (só o handle volta).
    const cabecalho = (components || []).find(
      (c: any) => String(c?.type || "").toUpperCase() === "HEADER"
    );
    const formatoDoCabecalho = String(cabecalho?.format || "").toUpperCase();
    const { headerFileName } = req.body;
    if (headerFileName && ["IMAGE", "VIDEO", "DOCUMENT"].includes(formatoDoCabecalho)) {
      // Best-effort: o template já existe na Meta e um erro aqui não pode virar
      // "falhou ao criar" (a pessoa recriaria e bateria em nome duplicado).
      // `upsert` porque recriar o mesmo nome/idioma troca a mídia, não soma.
      await TemplateMedia.upsert({
        companyId,
        whatsappId: whatsapp.id,
        templateName: name,
        language,
        format: formatoDoCabecalho,
        fileName: headerFileName
      } as any).catch((err: any) => {
        logger.error(
          `Template ${name} criado, mas a mídia do cabeçalho não foi gravada: ${err?.message}`
        );
      });
    }

    // Carrossel: a mídia de CADA card, pela posição. Mesmo motivo do cabeçalho
    // acima — o envio exige a mídia de todos os cards e a Meta não devolve a
    // amostra. Só grava se a lista bate com os cards criados: uma lista
    // desalinhada poria a foto de um produto no card do outro.
    const carrossel = (components || []).find(
      (c: any) => String(c?.type || "").toUpperCase() === "CAROUSEL"
    );
    const { cardFileNames } = req.body;
    if (
      carrossel &&
      Array.isArray(cardFileNames) &&
      cardFileNames.length === (carrossel.cards || []).length
    ) {
      try {
        // Pelo model, e não importando `database`: o import do banco no controller
        // derruba a suíte dele (os models mockados não têm metadado).
        await (TemplateMedia.sequelize as any).transaction(async (transaction: any) => {
          await TemplateMedia.destroy({
            where: {
              whatsappId: whatsapp.id,
              templateName: name,
              language,
              cardIndex: { [Op.ne]: null }
            },
            transaction
          });
          await TemplateMedia.bulkCreate(
            cardFileNames.map((fileName: string, cardIndex: number) => ({
              companyId,
              whatsappId: whatsapp.id,
              templateName: name,
              language,
              format: String(
                (carrossel.cards[cardIndex]?.components || []).find(
                  (c: any) => String(c?.type || "").toUpperCase() === "HEADER"
                )?.format || "IMAGE"
              ).toUpperCase(),
              fileName: path.basename(String(fileName)),
              cardIndex
            })) as any,
            { transaction }
          );
        });
      } catch (err: any) {
        // Best-effort, como o cabeçalho: o template já existe na Meta.
        logger.error(
          `Carrossel ${name} criado, mas as mídias dos cards não foram gravadas: ${err?.message}`
        );
      }
    }

    return res.json({
      message: "Template criado. Aguarde a aprovação da Meta.",
      template
    });
  } catch (err: any) {
    // O motivo real vem em `error_user_msg`; sem registrar, a recusa só
    // existia na tela de quem clicou.
    logger.warn(
      `[template] criação de "${name}" recusada na conexão ${whatsapp.id}: ${JSON.stringify(
        err?.response?.data || err?.message
      ).slice(0, 800)}`
    );
    throw new AppError(motivoDaRecusaDoTemplate(err), 400);
  }
};

/**
 * Força a sincronização dos templates da conexão e devolve a lista atualizada
 * (aprovados, ou todos com `?situacao=todas`). Para iasolution, dispara o sync
 * no Hub (busca da Meta); para official, apenas relista ao vivo da Graph API.
 * POST /official-templates/:whatsappId/sync
 */
export const sync = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params;
  const { companyId } = req.user;

  const whatsapp = await Whatsapp.findByPk(whatsappId);

  if (!whatsapp || whatsapp.companyId !== companyId) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (!TEMPLATE_CHANNELS.includes(whatsapp.channel)) {
    throw new AppError("Conexão não suporta envio de templates", 400);
  }

  try {
    const templates =
      whatsapp.channel === "iasolution"
        ? await syncIaSolutionTemplates(whatsapp)
        : await listOfficialTemplates(whatsapp);
    return res.json(filtrarPorSituacao(templates, req.query.situacao));
  } catch (err: any) {
    throw new AppError(
      err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        "Não foi possível sincronizar os templates"
    );
  }
};

/**
 * Envia um template por um ticket do canal oficial.
 * POST /official-templates/:ticketId/send
 * body: {
 *   templateName, languageCode,
 *   manualVariables?  ({ "{{1}}": "iPhone 13 Pro" }),
 *   processedText?    (o corpo do modelo, com os {{n}} — vira o histórico),
 *   components?       (formato bruto da Meta; tem prioridade),
 *   previewBody?      (idem, tem prioridade sobre o texto renderizado)
 * }
 *
 * As variáveis passaram a existir aqui em 2026-08-19: 15 dos 47 templates
 * aprovados têm `{{n}}`, e sem parâmetro a Meta recusa com 132000 — nenhum
 * deles podia ser disparado por uma pessoa.
 */
export const send = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const {
    templateName,
    languageCode,
    components,
    previewBody,
    manualVariables,
    processedText,
    carrossel
  } = req.body;

  if (!templateName || !languageCode) {
    throw new AppError("templateName e languageCode são obrigatórios", 400);
  }

  const ticket = await ShowTicketService(ticketId, companyId);

  if (!TEMPLATE_CHANNELS.includes(ticket.whatsapp?.channel)) {
    throw new AppError(
      "O atendimento não é de uma conexão que suporta templates",
      400
    );
  }

  // Carrossel: a conexão COMPLETA (o `ticket.whatsapp` do ShowTicketService
  // não traz o token, e é com ele que a mídia de cada card sobe à Meta).
  const pronto = carrossel
    ? await PrepararCarrosselService({
        whatsapp: await Whatsapp.findByPk(ticket.whatsappId),
        companyId,
        templateName,
        languageCode,
        variaveisDoCorpo: carrossel.variaveisDoCorpo || manualVariables,
        cards: Array.isArray(carrossel.cards) ? carrossel.cards : []
      })
    : null;

  await EnviarTemplatePeloCanal({
    ticket,
    templateName,
    languageCode,
    // O formato bruto vence, para não quebrar quem já mandava `components`.
    components: pronto
      ? pronto.components
      : components || montarComponentesDoCorpo(manualVariables),
    previewBody: pronto
      ? pronto.previewBody
      : previewBody || renderizarCorpo(processedText, manualVariables),
    dataJson: pronto?.dataJson,
    autor: autorUsuario(Number(req.user.id) || null)
  });

  return res.json({ message: "Template enviado" });
};

/**
 * Envio de template via API externa, autenticado pelo token da conexão
 * (middleware tokenAuth injeta req.params.whatsappId). Inicia conversas mesmo
 * com a janela de 24h fechada — o que o /api/messages/send não faz.
 *
 * POST /api/message-template/send
 * headers: Authorization: Bearer <token da conexão>
 * body: {
 *   number, templateName,
 *   languageCode?      (default "pt_BR"),
 *   processedText?     (texto com {{1}}, {{2}} — vira o preview no CRM),
 *   manualVariables?   ({ "{{1}}": "João" }),
 *   components?        (formato bruto da Meta; tem prioridade sobre manualVariables)
 * }
 */
export const sendExternal = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: string };
  const {
    number,
    templateName,
    languageCode,
    processedText,
    manualVariables,
    components
  } = req.body;

  if (!number || !templateName) {
    throw new AppError("number e templateName são obrigatórios", 400);
  }

  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (!TEMPLATE_CHANNELS.includes(whatsapp.channel)) {
    throw new AppError("Conexão não suporta envio de templates", 400);
  }

  const companyId = whatsapp.companyId;
  const cleanNumber = numeroDeDestino(number);

  const contact = await CreateOrUpdateContactService({
    name: cleanNumber,
    number: cleanNumber,
    isGroup: false,
    companyId,
    whatsappId: whatsapp.id
  });

  const ticketBase = await FindOrCreateTicketService(
    contact,
    whatsapp.id,
    0,
    companyId
  );

  const ticket = await ShowTicketService(ticketBase.id, companyId);

  await EnviarTemplatePeloCanal({
    ticket,
    templateName,
    languageCode: languageCode || "pt_BR",
    // `components` bruto vence; senão montamos a partir de manualVariables.
    components: components || montarComponentesDoCorpo(manualVariables),
    previewBody: renderizarCorpo(processedText, manualVariables),
    // Quem tem o token da conexão é o agente de IA (follow-up fora da janela).
    autor: AUTOR_IA
  });

  return res.json({ message: "Template enviado", ticketId: ticket.id });
};

/**
 * Lista os templates da conexão via API externa (token da conexão).
 * GET /api/message-template
 */
export const listExternal = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: string };

  const whatsapp = await Whatsapp.findByPk(whatsappId);
  if (!whatsapp) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (!TEMPLATE_CHANNELS.includes(whatsapp.channel)) {
    throw new AppError("Conexão não suporta templates", 400);
  }

  const templates = await listTemplatesByChannel(whatsapp);
  const approved = templates.filter((t: any) => t.status === "APPROVED");

  const { searchParam } = req.query as { searchParam?: string };
  const filtered = searchParam
    ? approved.filter((t: any) =>
        t.name?.toLowerCase().includes(searchParam.toLowerCase())
      )
    : approved;

  return res.json({ templates: filtered, count: filtered.length });
};

/**
 * Envia um template escolhendo a conexão (remetente) e o número de destino,
 * criando o contato/ticket se necessário. Usado para iniciar conversas.
 * POST /official-templates/send-to
 * body: {
 *   whatsappId, number, templateName, languageCode,
 *   manualVariables?, processedText?, components?, previewBody?
 * }
 * (as variáveis seguem a mesma regra do `send` acima)
 */
export const sendTo = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: actionUserId } = req.user;
  const {
    whatsappId,
    number,
    templateName,
    languageCode,
    components,
    previewBody,
    manualVariables,
    processedText,
    carrossel
  } = req.body;

  if (!whatsappId || !number || !templateName || !languageCode) {
    throw new AppError(
      "whatsappId, number, templateName e languageCode são obrigatórios",
      400
    );
  }

  const whatsapp = await Whatsapp.findByPk(whatsappId);

  if (!whatsapp || whatsapp.companyId !== companyId) {
    throw new AppError("ERR_NO_WAPP_FOUND", 404);
  }

  if (!TEMPLATE_CHANNELS.includes(whatsapp.channel)) {
    throw new AppError("Conexão não suporta envio de templates", 400);
  }

  const cleanNumber = numeroDeDestino(number);

  // Carrossel: preparado ANTES de criar contato e atendimento — mídia que falta
  // ou card a mais é recusado sem deixar um contato novo para trás.
  const pronto = carrossel
    ? await PrepararCarrosselService({
        whatsapp,
        companyId,
        templateName,
        languageCode,
        variaveisDoCorpo: carrossel.variaveisDoCorpo || manualVariables,
        cards: Array.isArray(carrossel.cards) ? carrossel.cards : []
      })
    : null;

  const contact = await CreateOrUpdateContactService({
    name: cleanNumber,
    number: cleanNumber,
    isGroup: false,
    companyId,
    whatsappId: whatsapp.id
  });

  const ticketBase = await FindOrCreateTicketService(
    contact,
    whatsapp.id,
    0,
    companyId
  );

  // recarrega com as associações (contact, channel) para o envio
  const ticket = await ShowTicketService(ticketBase.id, companyId);

  await EnviarTemplatePeloCanal({
    ticket,
    templateName,
    languageCode,
    components: pronto
      ? pronto.components
      : components || montarComponentesDoCorpo(manualVariables),
    previewBody: pronto
      ? pronto.previewBody
      : previewBody || renderizarCorpo(processedText, manualVariables),
    dataJson: pronto?.dataJson,
    autor: autorUsuario(Number(actionUserId) || null)
  });

  await AssumirTicketAoEnviarTemplateService(ticket, actionUserId, companyId);

  // O `uuid` vai junto porque quem envia de dentro do painel precisa ABRIR a
  // conversa logo depois, e a rota do frontend é /tickets/<uuid>: só o id
  // numérico obrigaria uma segunda requisição só para descobrir o uuid.
  return res.json({
    message: "Template enviado",
    ticketId: ticket.id,
    uuid: ticket.uuid
  });
};
