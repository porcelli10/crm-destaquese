import AppError from "../../errors/AppError";
import Ticket from "../../models/Ticket";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import CreateMessageService from "./CreateMessageService";
import ShowTicketService from "../TicketServices/ShowTicketService";
import { sendOfficialLocation } from "../WABAServices/whatsappOfficialApi";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import {
  coordenadasParaEnvio,
  urlDaLocalizacao
} from "../../helpers/localizacaoParaEnvio";
import { coordenadasDoQueFoiColado } from "../../helpers/resolverLinkDoMaps";
import { autorUsuario } from "../../helpers/autorDaMensagem";
import { camposDoAutor } from "../../helpers/autorDaMensagem";
import { logger } from "../../utils/logger";

interface Request {
  ticketId: number;
  companyId: number;
  /** id do usuário que apertou enviar — vira a autoria da mensagem. */
  userId: number;
  /** link do Google Maps ou "lat,lng"; ver helpers/localizacaoParaEnvio. */
  localizacao: string;
  nome?: string;
  endereco?: string;
}

/**
 * Envia uma LOCALIZAÇÃO pelo painel.
 *
 * Até 2026-08-31 o CRM nunca enviou este tipo. As 523 localizações "enviadas"
 * medidas em produção são eco do celular do atendente (436) ou um link do
 * Google Maps colado no campo de texto — e a diferença para o cliente é grande:
 * o link chega como um link, a localização chega como o card navegável do
 * WhatsApp, que abre no mapa do aparelho dele.
 *
 * ## Manda para a Meta PRIMEIRO, grava depois
 *
 * O contrário mostraria o card na tela do atendente com o cliente sem receber
 * nada — e uma localização que só existe do nosso lado é pior do que nenhuma,
 * porque quem clicou acredita ter mandado o endereço. Se a Meta recusar, nada é
 * gravado. Mesma ordem do `EnviarReacaoService`, e pelo mesmo motivo.
 *
 * ## Só o canal oficial
 *
 * Localização é endpoint próprio da Cloud API. O `uazapi`, o `hub` e o
 * `iasolution` têm formatos que não foram verificados, e o Instagram não tem
 * localização de mensagem na API dele. Fingir que funciona faria o atendente
 * clicar, ver o card, e o cliente não receber nada — a mesma régua da reação.
 *
 * ## O corpo é a MESMA URL dos webhooks
 *
 * `https://maps.google.com/maps?q=<lat>,<lng>`. A prévia da lista de
 * atendimentos, o card do Kanban, o Painel "Ao vivo" e o PDF leem o corpo:
 * gravar em outro formato faria a localização enviada aparecer diferente das
 * 1.281 que já existem. Nome e endereço vão em `dataJson`, ao lado — o mesmo
 * lugar onde o webhook passou a guardar o que a Meta manda.
 */
const EnviarLocalizacaoService = async ({
  ticketId,
  companyId,
  userId,
  localizacao,
  nome,
  endereco
}: Request): Promise<Message | null> => {
  /*
   * Coordenada, URL completa ou LINK ENCURTADO.
   *
   * O encurtado é resolvido abrindo o redirecionamento — ver
   * `resolverLinkDoMaps`. Antes ele era recusado com um "abra no navegador
   * primeiro", e isso mandava o atendente contornar justamente o caminho que o
   * app do Google Maps oferece no botão Compartilhar.
   *
   * A rede só é tocada quando é link encurtado; coordenada colada continua
   * instantânea.
   */
  const coord = await coordenadasDoQueFoiColado(localizacao);

  if (!coord) {
    /*
     * A recusa passa a REGISTRAR o que foi colado, cortado em 200 caracteres.
     *
     * Sem isto não havia como saber por que uma tentativa falhou: o valor
     * morria no `AppError` e o log ficava mudo — foi exatamente o que impediu
     * de diagnosticar a primeira reclamação sem perguntar ao usuário.
     */
    logger.warn(
      `[localizacao] nao reconhecida (empresa ${companyId}, ticket ${ticketId}): ` +
        `${String(localizacao ?? "").slice(0, 200)}`
    );

    coordenadasParaEnvio(localizacao);
  }

  const ticket = await ShowTicketService(ticketId, companyId);

  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);
  if (!whatsapp) throw new AppError("ERR_NO_WAPP_FOUND", 404);

  // O canal é lido da CONEXÃO e não do ticket, como o EnviarReacaoService faz:
  // o `ShowTicketService` não traz o token nem o canal por segurança.
  if (whatsapp.channel !== "official") {
    throw new AppError(
      "Enviar localização só funciona nas conexões do canal oficial.",
      400
    );
  }

  const nomeLimpo = (nome || "").trim();
  const enderecoLimpo = (endereco || "").trim();

  let wamid: string;
  try {
    wamid = await sendOfficialLocation({
      whatsapp,
      to: ticket.contact.number,
      latitude: coord.latitude,
      longitude: coord.longitude,
      name: nomeLimpo || undefined,
      address: enderecoLimpo || undefined
    });
  } catch (err: any) {
    logger.error(
      `Falha ao enviar localização no ticket ${ticketId}: ${
        err?.response?.data ? JSON.stringify(err.response.data) : err?.message
      }`
    );
    // A causa mais comum é a janela de 24h, e a frase genérica manda o
    // atendente olhar a página de conexões — o lugar errado.
    throw new AppError(motivoDaFalhaNoEnvio(err));
  }

  const corpo = urlDaLocalizacao(coord);

  const mensagem = await CreateMessageService({
    messageData: {
      id: wamid,
      ticketId: ticket.id,
      contactId: ticket.contactId,
      body: corpo,
      fromMe: true,
      read: true,
      mediaType: "conversation",
      ack: 1,
      ...camposDoAutor(autorUsuario(userId)),
      ...(nomeLimpo || enderecoLimpo
        ? {
            dataJson: JSON.stringify({
              nome: nomeLimpo,
              endereco: enderecoLimpo
            })
          }
        : {})
    },
    companyId
  });

  await ticket.update({ lastMessage: corpo });

  return mensagem;
};

export default EnviarLocalizacaoService;
