import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import * as Sentry from "@sentry/node";
import { logger } from "../../utils/logger";
import ServiceOrder from "../../models/ServiceOrder";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import ResolverDestinoDaOsService, { abrirAtendimentoParaOs } from "./ResolverDestinoDaOsService";
import { renderNotificationMessage } from "./serviceOrderNotifications";
import { variaveisDoTemplate } from "./serviceOrderTemplate";
import { montarComponentes } from "../../helpers/variaveisDeTemplate";
import { ShowServiceOrderNotificationsService } from "./ServiceOrderNotificationSettings";
import path from "path";
import fs from "fs";
import { Op } from "sequelize";
import uploadConfig from "../../config/upload";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import { ShowLembretesService } from "./lembretesDaOs";
import { fotosPendentes, lerFotosDoReparo } from "./entregaDaOs";
import { STATUS_QUE_ENCERRAM } from "./serviceOrderStatus";
// Local, e não de `./helpers`: aquele importa o socket, e o aviso roda (e é
// testado) sem ele.
const formatServiceOrderNumber = (n: number | string): string => String(n || 0).padStart(4, "0");

/*
 * "Pronto" quando o cliente tem outro equipamento em serviço (opção
 * `avisarProntoQuandoTodos`, 2026-11-30): o aviso fica guardado
 * (`avisoProntoAdiado`) até o último ficar pronto — aí sai UM aviso, que cita
 * os outros já prontos. Sem contato vinculado não dá para saber quem é o mesmo
 * cliente: segue como sempre.
 */
const decidirAvisoDePronto = async (
  serviceOrder: ServiceOrder,
  companyId: number
): Promise<{ adiar: boolean; outrosProntos: ServiceOrder[] }> => {
  if (!serviceOrder.contactId) return { adiar: false, outrosProntos: [] };
  const emServico = await ServiceOrder.count({
    where: {
      companyId,
      contactId: serviceOrder.contactId,
      id: { [Op.ne]: serviceOrder.id },
      status: { [Op.notIn]: STATUS_QUE_ENCERRAM }
    } as any
  });
  if (emServico > 0) return { adiar: true, outrosProntos: [] };
  const outrosProntos = await ServiceOrder.findAll({
    where: {
      companyId,
      contactId: serviceOrder.contactId,
      id: { [Op.ne]: serviceOrder.id },
      status: "concluido",
      avisoProntoAdiado: true,
      retiradoEm: null
    } as any,
    attributes: ["id", "number"]
  });
  return { adiar: false, outrosProntos };
};

/*
 * Fotos do reparo ainda não mandadas (opção `fotosNoAviso`): vão logo depois
 * do aviso, SÓ com a janela de 24h aberta — fora dela a Meta recusa mídia
 * solta, e as fotos esperam o próximo aviso. Marca `enviada` foto a foto.
 */
const mandarFotosDoReparo = async (serviceOrder: ServiceOrder, ticket: any): Promise<void> => {
  const fotos = lerFotosDoReparo(serviceOrder.fotosManutencao);
  const pendentes = fotosPendentes(fotos);
  if (!pendentes.length) return;
  const enviadas = new Set<string>();
  for (const foto of pendentes) {
    const arquivo = path.resolve(uploadConfig.directory, foto.arquivo);
    if (!fs.existsSync(arquivo)) continue;
    try {
      // eslint-disable-next-line no-await-in-loop
      await SendWhatsAppMedia({
        media: { path: arquivo, originalname: foto.arquivo, filename: foto.arquivo, mimetype: "image/jpeg" } as any,
        ticket,
        body: enviadas.size ? "" : `Fotos do serviço da O.S. ${formatServiceOrderNumber(serviceOrder.number)}`,
        autor: AUTOR_SISTEMA
      } as any);
      enviadas.add(foto.arquivo);
    } catch (err) {
      logger.warn(`[O.S. ${serviceOrder.id}] foto do reparo ${foto.arquivo} não saiu: ${err}`);
      break;
    }
  }
  if (enviadas.size) {
    await serviceOrder.update({
      fotosManutencao: JSON.stringify(fotos.map(f => (enviadas.has(f.arquivo) ? { ...f, enviada: true } : f)))
    });
  }
};

interface Request {
  serviceOrder: ServiceOrder;
  companyId: number;
  status: string;
}

/**
 * Avisa o cliente por WhatsApp quando a O.S. muda de status, se a empresa tiver
 * ligado o aviso daquele status (ver ServiceOrderNotificationSettings).
 *
 * Best-effort de propósito: a mudança de status já foi gravada quando isto
 * roda, então uma falha de envio (contato sem ticket, conexão fora do ar,
 * janela de 24h fechada no canal oficial) não pode derrubar a atualização.
 *
 * ## Janela fechada: o aviso sai pelo TEMPLATE do status (2026-11-21)
 *
 * O aviso é texto livre, e no canal oficial a Meta recusa texto livre fora da
 * janela de 24h. O cliente de balcão nunca escreveu, então para ele a janela
 * está SEMPRE fechada: a mensagem ficava no histórico com cara de enviada e
 * não chegava. Medido em 30 dias: 52 de 127 avisos "serviço finalizado" não
 * entregues (World Tech 26 de 74, Oficial TI 20 de 35, Jacell 6 de 12).
 *
 * Com a janela fechada e um template para o status (Avisos; o padrão de
 * "concluído" é o `pronto_retirada` do funil "Assistência técnica"), o aviso
 * sai por ele, com as variáveis da O.S. por posição. Recusado pela Meta, cai
 * no texto livre de antes.
 *
 * Não há mais trava para "a automação da coluna já manda o mesmo template"
 * (21/11): desde 23/11 a O.S. concluída leva o card para "Serviço finalizado"
 * SEM disparar a automação da coluna — então quem avisa é só a O.S. Com a
 * trava, a loja com a automação ficaria sem aviso nenhum.
 */
const NotifyServiceOrderStatusService = async ({
  serviceOrder,
  companyId,
  status
}: Request): Promise<void> => {
  try {
    const config = await ShowServiceOrderNotificationsService(companyId);
    const notification = config[status];

    if (!notification?.enabled) return;

    const { equipe } = await ShowLembretesService(companyId);
    let complemento = "";
    let outrosProntos: ServiceOrder[] = [];
    if (status === "concluido" && equipe.avisarProntoQuandoTodos) {
      const decisao = await decidirAvisoDePronto(serviceOrder, companyId);
      if (decisao.adiar) {
        await serviceOrder.update({ avisoProntoAdiado: true });
        logger.info(
          `[O.S. ${serviceOrder.id}] "pronto" adiado: o cliente tem outro equipamento em serviço`
        );
        return;
      }
      outrosProntos = decisao.outrosProntos;
      if (outrosProntos.length) {
        complemento = `\n\nTambém ${outrosProntos.length > 1 ? "estão prontas" : "está pronta"}: O.S. ${outrosProntos
          .map(o => formatServiceOrderNumber(o.number))
          .join(", ")}.`;
      }
    }

    const texto = renderNotificationMessage(notification.message, serviceOrder);

    if (!texto) return;
    const body = texto + complemento;
    const limparAdiados = async () => {
      if (outrosProntos.length) {
        await ServiceOrder.update(
          { avisoProntoAdiado: false },
          { where: { id: outrosProntos.map(o => o.id) } as any }
        );
      }
    };

    /*
     * `criarContato` fica FALSO aqui, e essa é a diferença que importa em
     * relação ao envio do PDF.
     *
     * O aviso roda sozinho a cada mudança de status. Criar contato e abrir
     * atendimento por causa disso seria um efeito que ninguém pediu ao arrastar
     * um card — e o aviso é texto livre, que a janela de 24h recusa de qualquer
     * forma num contato que nunca escreveu. Ele **procura** pelo telefone da
     * O.S., inclusive nas duas grafias do 9º dígito, e é isso que o faz alcançar
     * o cliente que já é contato: 7 dos 13 na Leo Cell, que até aqui não
     * recebiam aviso nenhum.
     */
    const destino = await ResolverDestinoDaOsService({
      serviceOrder,
      companyId,
      criarContato: false
    });

    const template = notification.template;

    /*
     * Contato que já existe mas nunca teve atendimento: a janela está fechada
     * por construção. Só com template vale abrir o atendimento — sem ele o
     * texto não sairia, e o card nasceria na fila FixIA para nada. Mesma
     * régua do envio do PDF.
     */
    if (!destino.ticketId && destino.contactId && template) {
      destino.ticketId = await abrirAtendimentoParaOs(destino.contactId, companyId);
    }

    if (!destino.ticketId) {
      logger.info(
        `[O.S. ${serviceOrder.id}] status "${status}" sem atendimento para avisar o cliente (${destino.motivo})`
      );
      return;
    }

    const ticket = await ShowTicketService(destino.ticketId, companyId);
    const canal = ticket.whatsapp?.channel;

    const dentroDaJanela =
      !canalTemJanela(canal) ||
      janelaAberta(await ultimaEntradaDoTicket(ticket.id, companyId));

    if (dentroDaJanela) {
      await SendWhatsAppMessage({ body, ticket, autor: AUTOR_SISTEMA });
      await limparAdiados();
      if (equipe.fotosNoAviso) await mandarFotosDoReparo(serviceOrder, ticket);

      logger.info(
        `[O.S. ${serviceOrder.id}] aviso de status "${status}" enviado no ticket ${destino.ticketId}`
      );
      return;
    }

    /*
     * Janela fechada: texto livre a Meta recusa. Sem template escolhido para
     * este status, nem tenta — a recusa só encheria o log e a conversa de um
     * balão vermelho que ninguém pediu.
     */
    if (!template || !CANAIS_COM_TEMPLATE.includes(canal)) {
      logger.info(
        `[O.S. ${serviceOrder.id}] status "${status}": janela de 24h fechada no ticket ${destino.ticketId} e sem template para o status em Avisos — cliente não avisado`
      );
      return;
    }

    const { variaveis, vazias } = variaveisDoTemplate(
      { enabled: true, ...template },
      serviceOrder
    );
    if (vazias.length) {
      logger.warn(
        `[O.S. ${serviceOrder.id}] status "${status}": template "${template.name}" usa ${vazias
          .map(v => `{{${v}}}`)
          .join(", ")}, e a O.S. está sem esse dado — cliente não avisado`
      );
      return;
    }

    // O cabeçalho de mídia, se o template tiver, vem do TemplateMedia gravado
    // na criação — o sender o preenche sozinho.
    try {
      await EnviarTemplatePeloCanal({
        ticket,
        templateName: template.name,
        languageCode: template.languageCode,
        components: montarComponentes({ manualVariables: variaveis }),
        autor: AUTOR_SISTEMA
      });
    } catch (err) {
      // Template inexistente na conta, não aprovado ou com variável a mais:
      // cai no texto livre, o comportamento de quem não tem template.
      logger.warn(
        `[O.S. ${serviceOrder.id}] aviso de status "${status}": template "${template.name}" não saiu (${err}); tentando o texto livre`
      );
      await SendWhatsAppMessage({ body, ticket, autor: AUTOR_SISTEMA });
      return;
    }

    await limparAdiados();
    logger.info(
      `[O.S. ${serviceOrder.id}] aviso de status "${status}" enviado pelo template "${template.name}" no ticket ${destino.ticketId}`
    );
  } catch (err) {
    Sentry.captureException(err);
    logger.error(
      `[O.S. ${serviceOrder.id}] falha ao avisar o cliente do status "${status}": ${err}`
    );
  }
};

export default NotifyServiceOrderStatusService;
