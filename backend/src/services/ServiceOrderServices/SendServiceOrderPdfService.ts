import fs from "fs";

import AppError from "../../errors/AppError";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { canalTemJanela, janelaAberta } from "../../helpers/janelaDeConversa";
import { logDeFalhaNoEnvio } from "../../helpers/logDeFalhaNoEnvio";
import { motivoDaFalhaNoEnvio } from "../../helpers/motivoDaFalhaNoEnvio";
import { montarComponentes } from "../../helpers/variaveisDeTemplate";
import { logger } from "../../utils/logger";
import Whatsapp from "../../models/Whatsapp";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import { ultimaEntradaDoTicket } from "../MessageServices/UltimaEntradaDoTicketService";
import { uploadOfficialMedia } from "../WABAServices/whatsappOfficialApi";
import GenerateServiceOrderPdfService from "./GenerateServiceOrderPdfService";
import ShowServiceOrderService from "./ShowServiceOrderService";
import ResolverDestinoDaOsService, {
  DestinoDaOs,
  abrirAtendimentoParaOs,
  reabrirAtendimentoParaOs
} from "./ResolverDestinoDaOsService";
import { ShowServiceOrderTemplateService } from "./ServiceOrderTemplateSettings";
import StatusDoTemplateDaOsService from "./StatusDoTemplateDaOsService";
import { variaveisDoTemplate } from "./serviceOrderTemplate";
import { linkPublicoDaOs } from "./valoresDaOs";
import { statusLabel } from "./serviceOrderStatus";
import {
  emitServiceOrder,
  formatServiceOrderNumber,
  reloadServiceOrder
} from "./helpers";

interface Request {
  id: string | number;
  companyId: number;
  ticketId?: number;
  body?: string;
}

export type MotivoDoEnvio =
  | DestinoDaOs["motivo"]
  | "janela_fechada"
  | "template_incompleto"
  | "template_recusado"
  | "template_em_analise"
  | "template_reprovado";

export interface ResultadoDoEnvio {
  ok: boolean;
  /** Como saiu: mídia livre (dentro da janela) ou template com o PDF colado. */
  via?: "midia" | "template";
  motivo?: MotivoDoEnvio;
  /** A frase que vai para a tela. */
  mensagem?: string;
  /**
   * O link público de acompanhamento, quando o WhatsApp não é caminho.
   *
   * Ele é a razão de este serviço **devolver** o problema em vez de lançar: um
   * `AppError` chega na tela como toast de dois segundos, e o que a pessoa
   * precisa fazer a seguir é COPIAR uma URL. Ver o comentário do controller.
   */
  link?: string;
  /**
   * Quando o cliente escreveu pela última vez — só quando a janela decidiu.
   *
   * É o número que faltava na tela: "não consigo enviar mesmo com a janela
   * aberta" (2026-09-15) era um cliente que tinha escrito às 09:59 da véspera e
   * um envio tentado às 10:36 — 37 minutos depois de a janela fechar. Sem a
   * hora à vista, a pessoa não tem como conferir a conta.
   */
  ultimaEntrada?: string | null;
}

/**
 * A frase que diz QUANDO o cliente falou por último, em horário de Brasília.
 *
 * O servidor roda em UTC; escrever a hora crua faria "09:59" virar "12:59" e a
 * pessoa concluir que a janela ainda está aberta.
 */
export const quandoOClienteEscreveu = (ultimaEntrada?: Date | null): string => {
  if (!ultimaEntrada) {
    return "Este cliente nunca escreveu para este número.";
  }

  const quando = new Date(ultimaEntrada).toLocaleString("pt-BR", {
    timeZone: "America/Sao_Paulo",
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });

  return `A última mensagem do cliente foi em ${quando} (horário de Brasília) — a janela de 24h fecha 24 horas depois dela.`;
};

const FRASES: Record<string, string> = {
  sem_telefone:
    "Esta O.S. não tem telefone. Preencha o telefone do cliente para poder enviar pelo WhatsApp.",
  telefone_incompleto:
    "O telefone da O.S. está incompleto: informe com DDD (ex.: 83 98670-8227).",
  sem_atendimento:
    "Não foi possível abrir uma conversa com este número. Confira se a conexão do WhatsApp está ativa.",
  /*
   * Vale para os DOIS ramos: o contato que nunca escreveu (não há atendimento) e
   * o atendimento cuja última entrada passou de 24h. São o mesmo problema para
   * quem clicou, e duas frases diferentes para a mesma coisa confundiriam.
   */
  janela_fechada:
    "O cliente não escreveu nas últimas 24 horas, e fora dessa janela a Meta só entrega template. " +
    "Mande o link abaixo por outro caminho, ou configure um template de O.S. em Avisos."
};

/**
 * Manda a Ordem de Serviço ao cliente — o PDF, pelo WhatsApp.
 *
 * ## São dois caminhos, e o que os separa é a janela de 24h
 *
 * | | |
 * |---|---|
 * | janela **aberta** | mídia livre, o caminho de sempre |
 * | janela **fechada** | template aprovado, com o PDF no header de DOCUMENTO |
 *
 * Não é preferência: fora da janela a Meta **recusa** mídia livre, e o único
 * jeito de entregar um arquivo é um template com header do tipo DOCUMENT.
 *
 * E a janela fechada é o caso NORMAL aqui, não a exceção. Medido na produção em
 * 2026-09-10, nas 15 O.S. da Leo Cell: **no instante em que a O.S. é criada a
 * janela estava fechada em 13**. O balcão atende quem entrou na loja, não quem
 * acabou de escrever no WhatsApp.
 *
 * ## Sem template configurado, o link público é a resposta
 *
 * O template depende de um modelo aprovado na WABA daquela loja, e a maioria não
 * tem. Nesse caso o serviço não força nada: devolve a frase e o **link público
 * da O.S.** (`/os/<token>`, que existe desde 2026-08-13), para a pessoa mandar
 * por onde puder. Um erro genérico deixaria o atendente sem próximo passo.
 */
const SendServiceOrderPdfService = async ({
  id,
  companyId,
  ticketId,
  body
}: Request): Promise<ResultadoDoEnvio> => {
  const serviceOrder = await ShowServiceOrderService(id, companyId);

  const destino = await ResolverDestinoDaOsService({
    serviceOrder,
    companyId,
    ticketId,
    criarContato: true
  });

  /*
   * Grava o contato na O.S. logo que ele é descoberto, e isso vale mais do que
   * economizar uma consulta no próximo envio: é o que faz o **aviso automático
   * de mudança de status** passar a funcionar nesta O.S. Ele usa o mesmo
   * resolvedor em modo só-leitura, então sem o vínculo gravado ele continuaria
   * desistindo em silêncio — como fazia nas 27 O.S. sem contato da base.
   */
  if (destino.contactId && destino.contactId !== serviceOrder.contactId) {
    await serviceOrder.update({ contactId: destino.contactId });

    /*
     * Avisar é best-effort: o vínculo já está gravado, e um erro de socket não
     * pode virar falha de um envio que ainda vai acontecer. É o mesmo emit de
     * qualquer edição de O.S., e é ele que faz a linha da lista e o cartão do
     * quadro mostrarem o contato sem F5.
     */
    try {
      emitServiceOrder(
        companyId,
        "update",
        await reloadServiceOrder(serviceOrder.id)
      );
    } catch (err) {
      logger.warn(`[O.S. ${serviceOrder.id}] socket indisponível ao gravar o contato: ${err}`);
    }
  }

  const config = await ShowServiceOrderTemplateService(companyId);

  /*
   * Contato sem atendimento nenhum. Ele existe (acabou de ser achado ou criado),
   * mas nunca houve mensagem — ou seja, a janela de 24h está fechada **por
   * construção**, e sem template não há o que mandar.
   *
   * Por isso o atendimento só é aberto quando HÁ template: abri-lo antes poria
   * um card na fila FixIA para uma pessoa que entrou na loja, nunca escreveu, e
   * cuja mensagem não vai sair de qualquer forma.
   */
  if (!destino.ticketId && destino.contactId && config.enabled) {
    destino.ticketId = await abrirAtendimentoParaOs(destino.contactId, companyId);
  }

  if (!destino.ticketId) {
    const semTemplate = !!destino.contactId && !config.enabled;

    return {
      ok: false,
      motivo: semTemplate ? "janela_fechada" : destino.motivo,
      mensagem: semTemplate
        ? `${quandoOClienteEscreveu(null)} ${FRASES.janela_fechada}`
        : FRASES[destino.motivo || "sem_atendimento"],
      link: linkPublicoDaOs(serviceOrder) || undefined
    };
  }

  let ticket = await ShowTicketService(destino.ticketId, companyId);

  /*
   * Atendimento fechado ou só de histórico importado volta ao funil: sem isso a
   * O.S. de cliente antigo não tinha card no Kanban (Oficial TI 27/10/2026).
   * Ver `reabrirAtendimentoParaOs`.
   */
  if (ticket.status === "closed" || ticket.importedHistory) {
    destino.ticketId = await reabrirAtendimentoParaOs(ticket, companyId);
    ticket = await ShowTicketService(destino.ticketId, companyId);
  }

  const { filePath, fileName } = await GenerateServiceOrderPdfService(
    id,
    companyId
  );

  const caption =
    body ||
    `Segue a Ordem de Serviço nº ${formatServiceOrderNumber(
      serviceOrder.number
    )} (${statusLabel(serviceOrder.status)}).`;

  const canal = ticket.whatsapp?.channel;

  /*
   * A janela só existe no canal oficial, então nos outros nem consultamos a
   * última entrada — seria uma consulta por envio para descobrir algo que não se
   * aplica.
   *
   * **O Instagram é a exceção conhecida, e ela é deliberada.** Lá existe janela
   * de 24h e NÃO existe template: passadas as 24h não há forma de reabrir a
   * conversa, nem pagando. O `canalTemJanela` não sabe disso (ele nasceu para o
   * indicador da tela), então o envio segue pela mídia e é a Meta quem recusa —
   * com a frase certa, que o `motivoDaFalhaNoEnvio` já escreve para o subcódigo
   * 2534022. Ensinar o helper sobre o Instagram mexeria no Painel Ao vivo e na
   * lista de atendimentos, que é outro assunto; há teste travando o
   * comportamento de hoje.
   */
  const ultimaEntrada = canalTemJanela(canal)
    ? await ultimaEntradaDoTicket(ticket.id, companyId)
    : null;
  const dentroDaJanela = !canalTemJanela(canal) || janelaAberta(ultimaEntrada);
  const quando = quandoOClienteEscreveu(ultimaEntrada);
  const ultimaEntradaIso = ultimaEntrada
    ? new Date(ultimaEntrada).toISOString()
    : null;

  if (dentroDaJanela) {
    /*
     * `SendWhatsAppMedia` é o dispatcher que já resolve o canal (oficial,
     * uazapi, hub, iasolution ou Baileys). Ele só usa path/mimetype/originalname
     * do objeto de mídia, então montamos um Multer.File mínimo.
     */
    const media = {
      path: filePath,
      originalname: fileName,
      filename: fileName,
      mimetype: "application/pdf",
      size: fs.statSync(filePath).size
    } as Express.Multer.File;

    await SendWhatsAppMedia({
      media,
      ticket,
      body: caption,
      autor: AUTOR_SISTEMA
    });

    return { ok: true, via: "midia" };
  }

  /*
   * A guarda de canal é cinto e suspensório: hoje só o `official` chega aqui,
   * porque só ele tem janela. Ela fica porque o dia em que outro canal ganhar
   * janela é justamente o dia em que montar um template para ele seria errado —
   * e o `CANAIS_COM_TEMPLATE` é a lista que sabe disso.
   */
  if (!config.enabled || !CANAIS_COM_TEMPLATE.includes(canal)) {
    return {
      ok: false,
      motivo: "janela_fechada",
      mensagem: `${quando} ${FRASES.janela_fechada}`,
      link: linkPublicoDaOs(serviceOrder) || undefined,
      ultimaEntrada: ultimaEntradaIso
    };
  }

  const { variaveis, vazias } = variaveisDoTemplate(config, serviceOrder);

  /*
   * Parâmetro em branco faz a Meta recusar a mensagem INTEIRA, com um `132000`
   * que não diz qual faltou. Recusar aqui, nomeando a variável, é o que permite
   * consertar — e é melhor do que preencher com um "-": o cliente receberia
   * "Sua O.S. do aparelho - está pronta" e quem apertou o botão não saberia por
   * quê. Mesma decisão do disparo em massa por template.
   */
  if (vazias.length) {
    return {
      ok: false,
      motivo: "template_incompleto",
      mensagem: `O template de O.S. usa ${vazias
        .map(v => `{{${v}}}`)
        .join(", ")}, e esta O.S. está sem esse dado. Preencha ou ajuste o template em Avisos.`,
      link: linkPublicoDaOs(serviceOrder) || undefined
    };
  }

  /*
   * O token não vem no `ticket.whatsapp` do `ShowTicketService` — ele é omitido
   * de propósito. Mesma busca que o `SendTemplateMessageOfficial` faz.
   */
  const whatsapp = await Whatsapp.findByPk(ticket.whatsappId);

  if (!whatsapp) throw new AppError("ERR_NO_WAPP_FOUND", 404);

  let mediaId: string;

  /*
   * O upload acontece FORA do sender, então ele não herda o tratamento de erro
   * dele — e um axios cru subindo daqui chegaria na tela como
   * `ERR_INTERNAL_SERVER_ERROR`, que é exatamente a classe de defeito que este
   * trabalho veio consertar. Token vencido, número em outra WABA e PDF recusado
   * pedem coisas diferentes de quem clicou, e o `motivoDaFalhaNoEnvio` já sabe
   * escrever cada uma.
   */
  try {
    mediaId = await uploadOfficialMedia({
      whatsapp,
      fileBuffer: fs.readFileSync(filePath),
      mimetype: "application/pdf",
      filename: fileName
    });
  } catch (err) {
    logDeFalhaNoEnvio("SendServiceOrderPdfService/upload", ticket, err);
    throw new AppError(motivoDaFalhaNoEnvio(err));
  }

  logger.info(
    `[O.S. ${serviceOrder.id}] janela fechada: enviando pelo template "${config.name}" com o PDF ${mediaId}`
  );

  /*
   * Sem `previewBody`: o corpo é buscado na Meta pelo próprio sender, DEPOIS do
   * envio, e é ele que vira o balão no histórico. Inventar um texto aqui
   * gravaria no CRM uma frase diferente da que o cliente leu — o defeito que o
   * `[Template enviado: x]` de 2026-08-20 já custou.
   */
  try {
    await EnviarTemplatePeloCanal({
      ticket,
      templateName: config.name,
      languageCode: config.languageCode,
      components: montarComponentes({
        documento: { mediaId, filename: fileName },
        manualVariables: variaveis
      }),
      // O mesmo PDF, que já está em public/: sem isto o balão dizia "segue em
      // anexo" sem anexo, e a equipe reenviava (Oficial TI, O.S. 0036).
      midiaDoHistorico: { mediaType: "document", fileName },
      autor: AUTOR_SISTEMA
    });
  } catch (err: any) {
    /*
     * A recusa do template devolve o LINK, não um erro seco — e o caso comum não
     * é defeito: o template recém-criado fica **PENDING** até a Meta aprovar, e
     * nesse intervalo o `132001` diz "modelo inexistente ou não aprovado".
     *
     * Quem está no balcão precisa de um próximo passo, e ele é o mesmo de sempre:
     * mandar o link. A frase da Meta vai junto, para a pessoa saber se é questão
     * de esperar a aprovação ou de arrumar o template.
     */
    logger.warn(
      `[O.S. ${serviceOrder.id}] template "${config.name}" recusado: ${err?.message}`
    );

    /*
     * "Não existe ou não está aprovado" cobre quatro situações, e duas delas
     * pedem o OPOSTO uma da outra: esperar (em análise) e criar outro
     * (reprovado). Medido em 2026-09-15: a Onteck criou o template às 10:36 e
     * tentou enviar seis vezes em vinte minutos, lendo "não existe" em todas —
     * e a tela não tinha como dizer "está na fila da Meta, espere". Uma
     * consulta à WABA separa os casos, e ela só custa aqui, depois da recusa.
     */
    const status = await StatusDoTemplateDaOsService(companyId, config);
    const link = linkPublicoDaOs(serviceOrder) || undefined;

    if (status.situacao === "em_analise") {
      return {
        ok: false,
        motivo: "template_em_analise",
        mensagem:
          `${quando} O template "${config.name}" já foi criado e está em análise na Meta — ` +
          "costuma levar alguns minutos, às vezes horas. Assim que ela aprovar, a O.S. " +
          "passa a sair pelo WhatsApp sozinha. Enquanto isso, mande o link abaixo.",
        link,
        ultimaEntrada: ultimaEntradaIso
      };
    }

    if (status.situacao === "reprovado" || status.situacao === "sem_documento") {
      const porque =
        status.situacao === "sem_documento"
          ? "foi aprovado sem cabeçalho de documento, e por isso não consegue levar o PDF"
          : `foi reprovado pela Meta${status.detalhe ? ` (${status.detalhe})` : ""}`;

      return {
        ok: false,
        motivo: "template_reprovado",
        mensagem:
          `${quando} O template "${config.name}" ${porque}. Crie outro, com um nome diferente. ` +
          "Enquanto isso, mande o link abaixo.",
        link,
        ultimaEntrada: ultimaEntradaIso
      };
    }

    return {
      ok: false,
      motivo: "template_recusado",
      mensagem: `${quando} ${err?.message ||
        "A Meta não aceitou o template."} Enquanto isso, mande o link abaixo.`,
      link,
      ultimaEntrada: ultimaEntradaIso
    };
  }

  return { ok: true, via: "template" };
};

export default SendServiceOrderPdfService;
