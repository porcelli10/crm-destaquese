import { Request, Response } from "express";
import { Op } from "sequelize";
import axios from "axios";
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
import CreateOrUpdateContactService from "../services/ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../services/TicketServices/FindOrCreateTicketService";
import AssumirTicketAoEnviarTemplateService from "../services/TicketServices/AssumirTicketAoEnviarTemplateService";

// Canais que suportam envio de message templates.
const TEMPLATE_CHANNELS = ["official", "iasolution"];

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
 * Envia um template pelo serviço correto conforme o canal do ticket.
 */
const sendTemplateByChannel = async (params: {
  ticket: any;
  templateName: string;
  languageCode: string;
  components?: any[];
  previewBody?: string;
}): Promise<void> => {
  if (params.ticket.whatsapp?.channel === "iasolution") {
    await SendTemplateMessageIaSolution(params);
    return;
  }
  await SendTemplateMessageOfficial(params);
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
 * Lista os message templates aprovados da conexão oficial informada.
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
    // só faz sentido enviar os aprovados
    const approved = templates.filter((t: any) => t.status === "APPROVED");
    return res.json(approved);
  } catch (err: any) {
    throw new AppError(
      err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        "Não foi possível carregar os templates"
    );
  }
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
    return res.json({
      message: "Template criado. Aguarde a aprovação da Meta.",
      template
    });
  } catch (err: any) {
    throw new AppError(
      err?.response?.data?.error?.message ||
        err?.response?.data?.message ||
        "Não foi possível criar o template"
    );
  }
};

/**
 * Força a sincronização dos templates da conexão e devolve a lista atualizada
 * (aprovados). Para iasolution, dispara o sync no Hub (busca da Meta); para
 * official, apenas relista ao vivo da Graph API.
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
    const approved = templates.filter((t: any) => t.status === "APPROVED");
    return res.json(approved);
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
 * body: { templateName, languageCode, components?, previewBody? }
 */
export const send = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const { templateName, languageCode, components, previewBody } = req.body;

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

  await sendTemplateByChannel({
    ticket,
    templateName,
    languageCode,
    components,
    previewBody
  });

  return res.json({ message: "Template enviado" });
};

/**
 * Monta o array `components` da Graph API a partir de um objeto simples de
 * variáveis ({ "{{1}}": "João", "{{2}}": "123" } ou { "1": "João" }). As
 * variáveis são ordenadas pelo número do placeholder e viram parâmetros do
 * corpo (component "body"). Retorna undefined se não houver variáveis.
 */
const buildBodyComponents = (
  manualVariables?: Record<string, string>
): any[] | undefined => {
  if (!manualVariables || typeof manualVariables !== "object") return undefined;

  const parsed = Object.keys(manualVariables)
    .map(key => ({
      index: parseInt(key.replace(/\D/g, ""), 10),
      value: manualVariables[key]
    }))
    .filter(v => !Number.isNaN(v.index))
    .sort((a, b) => a.index - b.index);

  if (!parsed.length) return undefined;

  return [
    {
      type: "body",
      parameters: parsed.map(v => ({ type: "text", text: String(v.value) }))
    }
  ];
};

/**
 * Substitui os placeholders {{n}} do texto pelos valores informados, para
 * gravar no histórico do CRM um corpo legível da mensagem enviada.
 */
const renderPreviewBody = (
  processedText?: string,
  manualVariables?: Record<string, string>
): string | undefined => {
  if (!processedText) return undefined;
  if (!manualVariables) return processedText;

  return Object.keys(manualVariables).reduce((text, key) => {
    const index = key.replace(/\D/g, "");
    const placeholder = new RegExp(`\\{\\{\\s*${index}\\s*\\}\\}`, "g");
    return text.replace(placeholder, String(manualVariables[key]));
  }, processedText);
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
  const cleanNumber = String(number).replace(/\D/g, "");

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

  await sendTemplateByChannel({
    ticket,
    templateName,
    languageCode: languageCode || "pt_BR",
    // `components` bruto vence; senão montamos a partir de manualVariables.
    components: components || buildBodyComponents(manualVariables),
    previewBody: renderPreviewBody(processedText, manualVariables)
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
 * body: { whatsappId, number, templateName, languageCode, components?, previewBody? }
 */
export const sendTo = async (req: Request, res: Response): Promise<Response> => {
  const { companyId, id: actionUserId } = req.user;
  const {
    whatsappId,
    number,
    templateName,
    languageCode,
    components,
    previewBody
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

  const cleanNumber = String(number).replace(/\D/g, "");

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

  await sendTemplateByChannel({
    ticket,
    templateName,
    languageCode,
    components,
    previewBody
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
