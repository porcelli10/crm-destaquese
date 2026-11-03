import { createContactListFromTag, createContactListFromTagAndContactList } from "../../controllers/CampaignController";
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
  id: number | string;
  name: string;
  status: string;
  scheduledAt: string;
  companyId: number;
  tagId: number | null;
  contactListId: number;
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

const UpdateService = async (data: Data, companyId: number): Promise<Campaign> => {
  const { id } = data;

  // Mesma razão do CreateService: canal fora da lista cairia no ramo do
  // WhatsApp calado, e a campanha sairia pelo meio errado.
  if (data.channel && !CANAIS.includes(data.channel)) {
    throw new AppError("Canal de campanha inválido.", 400);
  }

  const record = await Campaign.findByPk(id);

  if (!record) {
    throw new AppError("ERR_NO_CAMPAIGN_FOUND", 404);
  }

  if (companyId !== undefined && Number(record.companyId) !== Number(companyId)) {
    throw new AppError("ERR_NO_PERMISSION", 403);
  }

  if (["INATIVA", "PROGRAMADA", "CANCELADA"].indexOf(data.status) === -1) {
    throw new AppError(
      "Só é permitido alterar campanha Inativa e Programada",
      400
    );
  }

  if (
    data.scheduledAt != null &&
    data.scheduledAt != "" &&
    data.status === "INATIVA"
  ) {
    data.status = "PROGRAMADA";
  }

  if(record.tagId !== data.tagId) {
    if (data.tagId && typeof data.contactListId !== 'number') {
      const tagId = data.tagId;
      const campanhaNome = data.name;

      try {
        const contactListId = await createContactListFromTag(tagId, companyId, campanhaNome);

        data.contactListId = contactListId;
        data.tagId = Number(data.tagId);
      } catch (error) {
        throw new AppError('Error creating contact list');
      }
    }

    if (data.tagId && typeof data.contactListId === 'number') {
      const tagId = data.tagId;
      const campanhaNome = data.name;

      try {
        const contactListId = await createContactListFromTagAndContactList(tagId, data.contactListId, companyId, campanhaNome);

        data.contactListId = contactListId;
        data.tagId = Number(data.tagId);
      } catch (error) {
        throw new AppError('Error creating contact list');
      }
    }
  }

  const canais = normalizarCanais(data.channels);

  const motivo = motivoParaNaoDisparar({
    canais: data.channels === undefined ? undefined : canais,
    vaiDisparar: data.status === "PROGRAMADA",
    whatsappId:
      (data as any).whatsappId !== undefined ? (data as any).whatsappId : record.whatsappId
  });
  if (motivo) throw new AppError(motivo, 400);

  // Ver o CreateService: `channel` vira o primeiro canal, para a lista e os
  // filtros nao contradizerem o que a campanha faz.
  if (canais.length) {
    data.channel = canais[0].channel;
  }

  /*
   * Os canais sao gravados ANTES do resto.
   *
   * Eles sao a parte que pode ser recusada (falta assunto, falta template),
   * e a recusa tem de acontecer antes de a campanha mudar de nome ou de
   * horario — senao metade da edicao entra e a outra metade nao, e a tela
   * mostra um erro depois de ja ter alterado alguma coisa.
   */
  await GravarCanaisService(Number(record.id), data.channels, record.companyId);

  /*
   * `undefined` não mexe no que está gravado.
   *
   * A tela de campanhas não é o único caminho que faz `PUT` aqui, e sem a
   * guarda qualquer edição que não conheça estes campos apagaria o filtro
   * do público — devolvendo a campanha para a lista importada em silêncio.
   * Mesma régua do `pipelineId` da etiqueta.
   */
  if (data.audienceSource !== undefined) {
    data.audienceSource = origemDoPublico(data.audienceSource);
  }
  if (data.audienceFilters !== undefined) {
    data.audienceFilters = serializarFiltros(data.audienceFilters);
  }

  await record.update(data);

  await record.reload({
    include: [
      { model: ContactList },
      { model: Whatsapp, attributes: ["id", "name"] }
    ]
  });

  return record;
};

export default UpdateService;
