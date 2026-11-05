import axios from "axios";
import AppError from "../../errors/AppError";
import MetaConversionConfig from "../../models/MetaConversionConfig";
import { Op } from "sequelize";
import TicketReferral from "../../models/TicketReferral";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import Contact from "../../models/Contact";
import {
  enviarEvento,
  explicarErro,
  modoDeEnvio,
  nomeDoEventoNoModo
} from "./metaConversionsApi";
import RegistrarConversaoMetaService from "./RegistrarConversaoMetaService";
import { EVENTO_DE_AGENDAMENTO } from "./SendTicketLeadConversionService";

const GRAPH_BASE = "https://graph.facebook.com";
const version = (): string => process.env.FACEBOOK_GRAPH_VERSION || "v21.0";

/**
 * O token NUNCA sai daqui. Quem o tiver grava eventos falsos no dataset de
 * anúncios da empresa — e evento falso não se apaga: ele já entrou na
 * otimização da campanha.
 */
const semToken = (config: MetaConversionConfig | null) => {
  if (!config) return null;

  return {
    id: config.id,
    name: config.name || null,
    datasetId: config.datasetId,
    active: config.active,
    sendMode: modoDeEnvio(config.sendMode),
    hasToken: Boolean(config.accessToken),
    lastEventAt: config.lastEventAt,
    lastError: config.lastError,
    defaultValue: config.defaultValue != null ? Number(config.defaultValue) : null
  };
};

// Compatível com a tela antiga: devolve o primeiro destino.
export const MostrarConversionConfigService = async (companyId: number) => {
  const config = await MetaConversionConfig.findOne({
    where: { companyId },
    order: [["id", "ASC"]]
  });

  return semToken(config);
};

export const ListarConversionConfigsService = async (companyId: number) => {
  const configs = await MetaConversionConfig.findAll({
    where: { companyId },
    order: [["id", "ASC"]]
  });

  return configs.map(c => semToken(c));
};

/**
 * Confere se o par dataset + token realmente escreve, SEM gravar evento.
 *
 * O truque é mandar `data: []`. A Meta valida a credencial antes do corpo:
 * quem não pode escrever leva erro de permissão (#200/#10/#190) e quem pode
 * leva "param data must be non-empty" — que é a resposta que queremos ver.
 * Assim o admin descobre no cadastro, e não no primeiro negócio fechado.
 */
/**
 * Prova o caminho INTEIRO com um evento de teste (12/10/2026).
 *
 * O teste da credencial (`data: []`) passa e mesmo assim o evento real pode ser
 * recusado: foi o que aconteceu com a empresa 1 (100/2804132). Com o código de
 * teste do Gerenciador de Eventos, manda um LeadSubmitted de verdade — com o
 * clique de anúncio mais recente da empresa e a WABA dele — que só aparece em
 * "Eventos de teste" e não entra na otimização. Nada é gravado no CRM.
 */
const testarComEventoReal = async (
  datasetId: string,
  accessToken: string,
  companyId: number,
  testEventCode: string,
  sendMode?: string
): Promise<{ ok: boolean; message: string }> => {
  const modo = modoDeEnvio(sendMode);
  const nomeDoTeste = nomeDoEventoNoModo(EVENTO_DE_AGENDAMENTO, modo);
  const referral = await TicketReferral.findOne({
    where: { companyId, ctwaClid: { [Op.ne]: null } },
    include: [
      {
        model: Ticket,
        required: true,
        attributes: ["id", "whatsappId", "contactId"],
        include: [
          {
            model: Whatsapp,
            required: true,
            attributes: ["id", "officialWabaId"],
            where: { officialWabaId: { [Op.ne]: null } }
          }
        ]
      }
    ],
    order: [["createdAt", "DESC"]]
  });

  const wabaId = (referral as any)?.ticket?.whatsapp?.officialWabaId;
  if (!referral?.ctwaClid || !wabaId) {
    return {
      ok: false,
      message:
        "Credencial válida, mas esta empresa ainda não tem nenhum lead vindo de anúncio de WhatsApp para montar o evento de teste."
    };
  }

  try {
    const contactId = (referral as any)?.ticket?.contactId;
    const contato = modo === "crm" && contactId ? await Contact.findByPk(contactId) : null;
    const resposta = await enviarEvento(datasetId, accessToken, {
      eventName: EVENTO_DE_AGENDAMENTO,
      ctwaClid: referral.ctwaClid,
      wabaId,
      eventId: `crm-teste-${Date.now()}`,
      testEventCode,
      modo,
      contato: contato
        ? { phone: contato.number, email: contato.email, name: contato.name }
        : null
    });
    const recebidos = Number(resposta?.events_received || 0);
    await RegistrarConversaoMetaService({
      companyId,
      ticketId: referral.ticketId,
      datasetId,
      eventName: nomeDoTeste,
      origin: "teste",
      erro: recebidos > 0 ? null : "a Meta não contou o evento como recebido"
    });
    return {
      ok: recebidos > 0,
      message:
        recebidos > 0
          ? `A Meta aceitou o evento de teste. Confira em Gerenciador de Eventos > Eventos de teste (código ${testEventCode}).`
          : "A Meta respondeu sem recusar, mas não contou o evento como recebido."
    };
  } catch (err) {
    const motivo = explicarErro(err);
    await RegistrarConversaoMetaService({
      companyId,
      ticketId: referral.ticketId,
      datasetId,
      eventName: nomeDoTeste,
      origin: "teste",
      erro: motivo
    });
    return { ok: false, message: `A Meta recusou o evento: ${motivo}` };
  }
};

export const TestarConversionConfigService = async (
  datasetId: string,
  accessToken: string,
  opcoes?: { companyId?: number; testEventCode?: string; sendMode?: string }
): Promise<{ ok: boolean; message: string }> => {
  if (!datasetId || !accessToken) {
    throw new AppError("Informe o dataset e o token.", 400);
  }

  const codigo = String(opcoes?.testEventCode || "").trim();

  try {
    await axios.post(
      `${GRAPH_BASE}/${version()}/${String(datasetId).trim()}/events`,
      { data: [] },
      { params: { access_token: accessToken.trim() }, timeout: 30000 }
    );

    // Não deve acontecer (corpo vazio), mas aceitar é aceitar.
    return { ok: true, message: "Dataset e token aceitos pela Meta." };
  } catch (err: any) {
    const meta = err?.response?.data?.error;
    const msg = String(meta?.message || "");

    if (msg.includes("data must be non-empty")) {
      if (codigo && opcoes?.companyId) {
        return testarComEventoReal(
          String(datasetId).trim(),
          accessToken.trim(),
          opcoes.companyId,
          codigo,
          opcoes.sendMode
        );
      }
      return {
        ok: true,
        message:
          "Token válido para este dataset. Isso NÃO prova que a Meta aceita o evento de conversa — informe o código de teste do Gerenciador de Eventos para mandar um evento de teste de verdade."
      };
    }

    return { ok: false, message: explicarErro(err) };
  }
};

export const SalvarConversionConfigService = async (params: {
  companyId: number;
  /** Edita este destino. Sem id: a tela antiga (primeiro destino) ou `criar`. */
  id?: number;
  /** Cria um destino novo, mesmo que a empresa já tenha outros. */
  criar?: boolean;
  name?: string;
  datasetId: string;
  accessToken?: string;
  active?: boolean;
  defaultValue?: number | string | null;
  /** "whatsapp" (conversa) ou "crm". Ausente = mantém o que está. */
  sendMode?: string;
}) => {
  const { companyId, datasetId, accessToken, active } = params;
  // Valor médio da venda (10/10/2026): vazio/0 = não usar.
  const valorMedio =
    params.defaultValue === undefined
      ? undefined
      : Number(String(params.defaultValue ?? "").replace(",", ".")) > 0
        ? Number(String(params.defaultValue).replace(",", "."))
        : null;
  const nome = params.name === undefined ? undefined : String(params.name).trim() || null;

  if (!datasetId || !String(datasetId).trim()) {
    throw new AppError("Informe o id do dataset (pixel).", 400);
  }

  // O companyId vai na BUSCA: um id solto não edita o destino de outra empresa.
  let existente: MetaConversionConfig | null = null;
  if (params.id) {
    existente = await MetaConversionConfig.findOne({
      where: { id: params.id, companyId }
    });
    if (!existente) throw new AppError("Destino de conversão não encontrado.", 404);
  } else if (!params.criar) {
    existente = await MetaConversionConfig.findOne({
      where: { companyId },
      order: [["id", "ASC"]]
    });
  }

  // Sem token novo, mantém o guardado: a tela nunca recebe o token de volta,
  // então exigi-lo em toda edição obrigaria a recolar o token só para trocar
  // o dataset ou desligar o envio.
  const token = accessToken?.trim() || existente?.accessToken;

  if (!token) {
    throw new AppError("Informe o token de acesso do dataset.", 400);
  }

  const teste = await TestarConversionConfigService(String(datasetId), token);
  if (!teste.ok) {
    throw new AppError(`A Meta recusou: ${teste.message}`, 400);
  }

  if (existente) {
    await existente.update({
      datasetId: String(datasetId).trim(),
      accessToken: token,
      active: active !== undefined ? active : existente.active,
      ...(nome !== undefined ? { name: nome } : {}),
      ...(valorMedio !== undefined ? { defaultValue: valorMedio } : {}),
      ...(params.sendMode !== undefined ? { sendMode: modoDeEnvio(params.sendMode) } : {}),
      lastError: null
    });
    return semToken(existente);
  }

  const criado = await MetaConversionConfig.create({
    companyId,
    name: nome ?? null,
    datasetId: String(datasetId).trim(),
    accessToken: token,
    active: active !== undefined ? active : true,
    defaultValue: valorMedio ?? null,
    sendMode: modoDeEnvio(params.sendMode)
  } as any);

  return semToken(criado);
};

export const RemoverConversionConfigService = async (
  companyId: number,
  id?: number
): Promise<void> => {
  const config = await MetaConversionConfig.findOne({
    where: id ? { companyId, id } : { companyId },
    order: [["id", "ASC"]]
  });
  if (!config) {
    throw new AppError("Nenhum destino de conversão configurado.", 404);
  }

  // Os logs ficam (configId vira nulo e o nome copiado continua legível).
  await config.destroy();
};
