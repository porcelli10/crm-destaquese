import * as Yup from "yup";
import AppError from "../../errors/AppError";
import Campaign from "../../models/Campaign";
import {
  origemDoPublico,
  serializarFiltros
} from "../../helpers/publicoDaCampanha";
import ContactList from "../../models/ContactList";
import Whatsapp from "../../models/Whatsapp";
import GravarCanaisService from "./GravarCanaisService";
import { normalizarCanais, motivoParaNaoDisparar } from "../../helpers/canaisDaCampanha";

interface Data {
  name: string;
  status: string;
  scheduledAt: string;
  companyId: number;
  contactListId: number;
  tagId: number | null;
  message1?: string;
  message2?: string;
  message3?: string;
  message4?: string;
  message5?: string;
  fileListId: number;
  /** "whatsapp" (padrão), "sms" ou "email" */
  channel?: string;
  /**
   * Os canais desta campanha, com o texto e o atraso de cada um.
   *
   * Ausente = nao mexe nos canais gravados. Lista vazia = tire todos.
   */
  channels?: any[];
  /**
   * De onde sai o público: `list` (a lista importada) ou `contacts` (a base
   * real, por filtro). Ver `helpers/publicoDaCampanha`.
   */
  audienceSource?: string;
  /** O filtro do público. Objeto vindo da tela ou a string já pronta. */
  audienceFilters?: any;
}

const CANAIS = ["whatsapp", "sms", "email"];

const CreateService = async (data: Data): Promise<Campaign> => {
  const { name } = data;

  const ticketnoteSchema = Yup.object().shape({
    name: Yup.string()
      .min(3, "ERR_CAMPAIGN_INVALID_NAME")
      .required("ERR_CAMPAIGN_REQUIRED")
  });

  try {
    await ticketnoteSchema.validate({ name });
  } catch (err: any) {
    throw new AppError(err.message);
  }

  // Canal desconhecido não pode chegar ao banco: o disparador ramifica por
  // igualdade exata, e um valor fora da lista cairia no ramo do WhatsApp sem
  // ninguém perceber — a campanha sairia pelo meio errado.
  if (data.channel && !CANAIS.includes(data.channel)) {
    throw new AppError("Canal de campanha inválido.", 400);
  }

  if (data.scheduledAt != null && data.scheduledAt != "") {
    data.status = "PROGRAMADA";
  }

  /*
   * `channel` continua existindo e passa a ser o PRIMEIRO canal.
   *
   * Ele nao manda mais em nada no disparo — quem manda e o canal do envio
   * —, mas a lista de campanhas, os filtros e qualquer integracao antiga
   * ainda leem essa coluna. Deixa-la com o valor de outro canal faria a
   * tela dizer uma coisa e a campanha fazer outra.
   */
  const canais = normalizarCanais(data.channels);

  const motivo = motivoParaNaoDisparar({
    canais: data.channels === undefined ? undefined : canais,
    vaiDisparar: data.status === "PROGRAMADA",
    whatsappId: (data as any).whatsappId
  });
  if (motivo) throw new AppError(motivo, 400);

  if (canais.length) {
    data.channel = canais[0].channel;
  }

  // O filtro é normalizado ANTES de gravar: o que vai para o banco é o
  // texto peneirado, nunca o corpo da requisição.
  data.audienceSource = origemDoPublico(data.audienceSource);
  data.audienceFilters = serializarFiltros(data.audienceFilters);

  const record = await Campaign.create(data);

  await GravarCanaisService(record.id, data.channels, record.companyId);

  await record.reload({
    include: [
      { model: ContactList },
      { model: Whatsapp, attributes: ["id", "name"] }
    ]
  });

  return record;
};

export default CreateService;
