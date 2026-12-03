import fs from "fs";
import path from "path";
import { extension as mimeExtension } from "mime-types";
import * as Sentry from "@sentry/node";

import { getIO } from "../../libs/socket";
import { logger } from "../../utils/logger";
import parseIncomingMessage, {
  MediaInfo,
  TEXTO_NAO_SUPORTADA_PARA_AGENTE
} from "../../helpers/conteudoDaMensagemOficial";
import Whatsapp from "../../models/Whatsapp";
import Message from "../../models/Message";
import CreateOrUpdateContactService from "../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService, {
  SOMAR_UMA_NAO_LIDA
} from "../TicketServices/FindOrCreateTicketService";
import { AUTOR_CELULAR, camposDoAutor } from "../../helpers/autorDaMensagem";
import { comRetentativaDeRede } from "../../helpers/retentativaDeRede";
import { mapStatusToAck } from "./ackOficial";
import AplicarEdicaoOuRemocao from "./AplicarEdicaoOuRemocao";
import AplicarReacao from "./AplicarReacao";
import ResponderPesquisaDeSatisfacaoService from "../SatisfactionSurveyServices/ResponderPesquisaDeSatisfacaoService";
import UpdateTicketService from "../TicketServices/UpdateTicketService";
import { deveAplicarAck } from "../../helpers/ackDaMensagem";
import RecusaDoEnvioDaCampanhaService from "../CampaignService/RecusaDoEnvioDaCampanhaService";
import { motivoDoErroDaMeta } from "../../helpers/motivoDaFalhaNoEnvio";
import CreateMessageService from "../MessageServices/CreateMessageService";
import {
  downloadOfficialMedia,
  getOfficialMediaUrl
} from "./whatsappOfficialApi";
import DispatchOfficialIntegration from "./DispatchOfficialIntegration";
import EncaminharPonteService from "./EncaminharPonteService";
import DispatchAutomationWebhook from "../TicketServices/DispatchAutomationWebhook";
import AcceptTicketFromPhoneReply from "../TicketServices/AcceptTicketFromPhoneReply";
import SaveTicketReferralService from "../TicketServices/SaveTicketReferralService";
import DetectarOrigemDoLeadService from "../LeadOriginServices/DetectarOrigemDoLeadService";
import MarcarLeadOrganicoService from "../LeadOriginServices/MarcarLeadOrganicoService";
import RunMessageReceivedAutomationsService from "../KanbanAutomationServices/RunMessageReceivedAutomationsService";
import DistribuirAtendimentoService from "../TicketDistributionServices/DistribuirAtendimentoService";
import emFilaPorChave from "../../helpers/filaPorChave";

const publicFolder = path.resolve(__dirname, "..", "..", "..", "public");


/**
 * Baixa uma mídia recebida e salva na pasta public. Retorna o nome do arquivo.
 *
 * A retentativa é do `comRetentativaDeRede` — o porquê está lá. O que importa
 * aqui: a URL é resolvida de novo a cada tentativa, e não reaproveitada. Se a
 * anterior expirou (`ext=`, ~5 min), insistir nela falharia sempre.
 */
export const downloadAndStoreMedia = async (
  whatsapp: Whatsapp,
  mediaId: string
): Promise<string | null> =>
  comRetentativaDeRede(
    async () => {
      const { url, mimeType } = await getOfficialMediaUrl(whatsapp, mediaId);
      if (!url) return null;

      const buffer = await downloadOfficialMedia(whatsapp, url);
      const ext = mimeExtension(mimeType) || "bin";
      const fileName = `${new Date().getTime()}_${mediaId}.${ext}`;

      if (!fs.existsSync(publicFolder)) {
        fs.mkdirSync(publicFolder, { recursive: true });
      }
      fs.writeFileSync(path.join(publicFolder, fileName), buffer);
      return fileName;
    },
    { descricao: `Download da mídia oficial ${mediaId}` }
  );

/**
 * Traduz o status da Cloud API para a escala de `ack` que a CONVERSA usa.
 *
 * A escala do CRM é a do Baileys, que veio primeiro e é a que
 * `MessagesList.renderMessageAck` interpreta:
 *
 *   0 erro · 1 pendente · 2 enviada · 3 entregue · 4/5 lida
 *
 * Até 2026-08-07 este mapa devolvia um número a menos em tudo (`sent → 1`,
 * `read → 3`), e o resultado aparecia na tela como três defeitos:
 *
 *   - mensagem enviada ficava com o RELÓGIO, porque 1 é "pendente";
 *   - mensagem lida aparecia como só entregue;
 *   - e `failed → 5` pintava o tique VERDE DE LIDA numa mensagem que não
 *     chegou — o pior dos três, porque o atendente acreditava no envio.
 *
 * Escala errada não dá erro em lugar nenhum: só mente na tela.
 */
// A tradução mora em `ackOficial.ts` desde 2026-08-14, para o histórico da
// Coexistência usar exatamente a mesma — uma segunda escala repetiria o bug
// que pintava de verde mensagem recusada pela operadora.

/**
 * Processa um objeto `value` de uma mudança (change) do webhook oficial.
 *
 * `field === "messages"`           → mensagens recebidas + atualizações de ack.
 * `field === "smb_message_echoes"` → Coexistência: mensagens que o atendente
 *                                    enviou pelo app WhatsApp Business.
 */
const HandleOfficialWebhook = async (
  value: any,
  field = "messages"
): Promise<void> => {
  const phoneNumberId = value?.metadata?.phone_number_id;
  if (!phoneNumberId) return;

  let whatsapp = await Whatsapp.findOne({
    where: { officialPhoneNumberId: phoneNumberId, channel: "official" }
  });

  // Fallback: o botão "Testar" do webhook na Meta envia um phone_number_id
  // fictício, que não casa com nenhuma conexão. Se existir exatamente UMA
  // conexão oficial cadastrada, usamos ela para que o teste apareça no CRM.
  if (!whatsapp) {
    const officialConnections = await Whatsapp.findAll({
      where: { channel: "official" }
    });
    if (officialConnections.length === 1) {
      whatsapp = officialConnections[0];
      logger.info(
        `Webhook oficial sem phone_number_id correspondente (${phoneNumberId}); usando a única conexão oficial (id ${whatsapp.id}) como fallback`
      );
    }
  }

  if (!whatsapp) {
    logger.warn(
      `Webhook oficial recebido para phone_number_id ${phoneNumberId} sem conexão correspondente`
    );
    return;
  }

  // Conexão do SaaS de agentes: repassa cru e para. Vem antes de TUDO — do
  // echo, do ack e da mensagem — porque nenhum deles pode deixar rastro aqui.
  if (whatsapp.somentePonte) {
    await EncaminharPonteService(whatsapp, field, value);
    return;
  }

  const companyId = whatsapp.companyId;
  const io = getIO();

  // --- Coexistência: echo das mensagens enviadas pelo app do celular ---
  if (field === "smb_message_echoes") {
    const echoes = Array.isArray(value.message_echoes)
      ? value.message_echoes
      : [];

    logger.info(
      `Coexistência: ${echoes.length} echo(s) para a conexão ${whatsapp.id} (${whatsapp.name})`
    );

    for (const echo of echoes) {
      try {
        // O echo não traz só mensagens novas: apagar ou editar uma mensagem no
        // celular também chega aqui, como um tipo próprio que referencia a
        // original. Tem que vir ANTES do guard de "já gravada" — nesses casos o
        // esperado é justamente que ela já exista.
        //
        // A implementação é COMPARTILHADA com o caminho da mensagem recebida,
        // que traz o payload idêntico — ver `AplicarEdicaoOuRemocao`. Duas
        // divergiriam no silêncio: um lado marcaria a mensagem como apagada e o
        // outro não, conforme quem apagou.
        //
        // Sem disparo para o agente de IA: quem sinalizou que um humano assumiu
        // foi a mensagem original, já encaminhada na hora.
        if (
          await AplicarEdicaoOuRemocao({ msg: echo, companyId, origem: "eco" })
        ) {
          continue;
        }

        // A reação da LOJA, feita no celular. Mesma posição e mesma razão da
        // chamada acima: ela referencia uma mensagem que já existe, e não
        // pode virar mensagem nova.
        if (await AplicarReacao({ msg: echo, companyId, origem: "eco" })) {
          continue;
        }

        // Idempotência: a Meta reentrega o webhook quando não recebe 200 a
        // tempo. Como o id da Message é o próprio wamid e CreateMessageService
        // faz upsert, reprocessar sobrescreveria o ack já recebido e dispararia
        // de novo o aviso de "humano assumiu" para o agente de IA.
        const alreadyStored = await Message.findByPk(echo.id);
        if (alreadyStored) continue;

        const { body, media, dados } = parseIncomingMessage(echo, { eco: true });

        let mediaUrl: string | undefined;
        let mediaType = "conversation";

        if (media?.mediaId) {
          const fileName = await downloadAndStoreMedia(whatsapp, media.mediaId);
          if (fileName) {
            mediaUrl = fileName;
            mediaType = media.mediaType;
          }
        }

        // Tipo que não sabemos ler (ou mídia que não baixou) viraria uma
        // mensagem em branco no meio da conversa — e um body vazio indo para o
        // agente de IA. Descartamos antes de criar contato/ticket, para não
        // abrir atendimento por causa de um echo que não tem conteúdo.
        if (!body && !mediaUrl) {
          logger.warn(
            `Coexistência: echo ${echo.id} do tipo "${echo.type}" sem conteúdo aproveitável — ignorado. Payload: ${JSON.stringify(
              echo
            )}`
          );
          continue;
        }

        // No echo, `from` é o número do próprio negócio — o cliente é o `to`.
        //
        // O `to` falta em parte dos echoes (16 de 136 em 24h, medido em
        // produção em 2026-08-06). Sem este guard a falha acontecia lá dentro,
        // no `rawNumber.replace` do CreateOrUpdateContactService, como um
        // TypeError que não dizia de qual echo veio — e a mensagem que o
        // atendente mandou pelo celular sumia sem deixar rastro.
        //
        // Logamos o payload inteiro porque ainda não sabemos que echo é esse; a
        // suspeita é mensagem de grupo, que a Coexistência não cobre. Só o
        // payload real vai dizer.
        //
        // `to_user_id` NÃO serve de substituto: vem como "BR.959445630501504",
        // não é telefone, e viraria um contato com número inválido.
        if (!echo.to) {
          logger.warn(
            `Coexistência: echo ${echo.id} do tipo "${echo.type}" sem destinatário (to) — ignorado. Payload: ${JSON.stringify(
              echo
            )}`
          );
          continue;
        }

        const contact = await CreateOrUpdateContactService({
          name: echo.to,
          number: echo.to,
          isGroup: false,
          companyId,
          whatsappId: whatsapp.id
        });

        const ticket = await FindOrCreateTicketService(
          contact,
          whatsapp.id,
          // Eco do que o atendente mandou pelo celular: quem respondeu, leu.
          // Passava `1` e a própria resposta virava "1 não lida".
          0,
          companyId
        );

        await CreateMessageService({
          messageData: {
            id: echo.id,
            ticketId: ticket.id,
            contactId: contact.id,
            body,
            fromMe: true,
            read: true,
            // 2 = enviada. O eco só existe porque a mensagem JÁ SAIU do
            // celular do atendente; nascer como 1 ("pendente") deixava o
            // relógio na tela para sempre, porque a Meta quase nunca manda
            // atualização de status para mensagem enviada pelo app.
            ack: 2,
            mediaType,
            mediaUrl,
            // Eco da Coexistência: quem digitou foi uma PESSOA, no app do
            // celular. É o único lugar do sistema onde isso é identificável —
            // e é justamente a resposta que não aparece em lugar nenhum como
            // trabalho humano, porque não passou pelo CRM.
            ...camposDoAutor(AUTOR_CELULAR),
            /*
             * O eco também traz localização, e é o maior grupo delas: das 523
             * enviadas medidas em produção, 436 vieram por aqui — o atendente
             * mandando a localização da loja pelo celular. Sem isto o nome e o
             * endereço se perderiam justamente no caso mais comum.
             */
            ...(dados ? { dataJson: dados } : {})
          },
          companyId
        });

        await ticket.update({ lastMessage: body });

        logger.info(
          `Coexistência: echo ${echo.id} gravado no ticket ${ticket.id} (contato ${echo.to})`
        );

        // O atendente respondeu pelo celular: leva o ticket para "Atendendo".
        // Roda em todo echo, na mesma régua do disparo que pausa a IA logo
        // abaixo — todo `smb_message_echoes` é, por definição, mensagem
        // digitada no aparelho: a Meta não ecoa o que sai pela Cloud API.
        await AcceptTicketFromPhoneReply(ticket, companyId, "Coexistência");

        // O atendente respondeu pelo celular — um humano assumiu a conversa
        // fora do CRM. Avisamos os dois canais do agente de IA para ele pausar,
        // exatamente como faria se a resposta tivesse saído daqui.
        //
        // Não há risco de o bot responder a si mesmo: vai `fromMe: true`, e o
        // caminho de envio do próprio CRM (SendTextMessageOfficial) já dispara
        // essa mesma integração com `fromMe: true` desde sempre.
        await DispatchOfficialIntegration({
          whatsapp,
          ticket,
          contact,
          message: {
            id: echo.id,
            body,
            fromMe: true,
            mediaType,
            mediaUrl
          },
          raw: echo,
          source: "smb_app"
        });

        // Não mandamos nada pelo canal de automação aqui. O aceite acima já
        // dispara ticket.accepted, que é o evento que o agente entende como
        // "humano assumiu"; e quando o ticket já estava aberto, o agente se
        // pausa pelo fromMe do dispatch acima. Um evento próprio
        // ("ticket.human_replied") foi tentado e o agente respondeu erro a cada
        // echo — ele só trata accepted/assigned/closed/resolved.
      } catch (err) {
        Sentry.captureException(err);
        logger.error(`Erro ao processar echo de mensagem (Coexistência): ${err}`);
      }
    }

    return;
  }

  // --- Atualizações de status (ack) ---
  if (Array.isArray(value.statuses)) {
    for (const status of value.statuses) {
      try {
        const messageToUpdate = await Message.findByPk(status.id);
        if (messageToUpdate) {
          const ack = mapStatusToAck(status.status);
          if (deveAplicarAck(messageToUpdate.ack, ack)) {
            // A Meta manda o motivo AQUI, e só aqui: a mensagem fora da janela
            // de 24h costuma ser ACEITA no POST (devolve wamid) e recusada
            // depois, neste webhook. Sem guardar o motivo, a tela só poderia
            // dizer "não entregue" — que não diz o que fazer a respeito.
            const motivo =
              ack === 0 ? motivoDoErroDaMeta(status.errors?.[0]) : null;

            await messageToUpdate.update({
              ack,
              ...(motivo ? { failureReason: motivo } : {})
            });

            // Envio de campanha que a Meta recusou depois: deixa de contar
            // como entregue no relatório da campanha.
            if (ack === 0) {
              await RecusaDoEnvioDaCampanhaService(String(status.id), motivo);
            }

            if (ack === 0) {
              logger.warn(
                `Envio recusado pela Meta: ${status.id} — ${
                  motivo || "sem motivo no payload"
                } (payload: ${JSON.stringify(status.errors || [])})`
              );
            }

            io.to(messageToUpdate.ticketId.toString()).emit(
              `company-${companyId}-appMessage`,
              { action: "update", message: messageToUpdate }
            );
          }
        }
      } catch (err) {
        Sentry.captureException(err);
        logger.error(`Erro ao atualizar status oficial: ${err}`);
      }
    }
  }

  // --- Mensagens recebidas ---
  if (Array.isArray(value.messages)) {
    for (const msg of value.messages) {
      try {
        /*
         * O cliente editou ou apagou uma mensagem.
         *
         * Vem ANTES de contato e ticket de propósito. O
         * `FindOrCreateTicketService` logo abaixo **reabre atendimento fechado
         * em `pending`**: apagar uma mensagem de uma conversa antiga
         * ressuscitava o atendimento e ainda deixava dentro dele um balão
         * dizendo `Mensagem de tipo "revoke" ainda não exibida pelo CRM`.
         *
         * Medido em 2026-08-24: 61 `edit` e 56 `revoke` em 14 empresas desde
         * 20/08, todos por este caminho.
         */
        if (
          await AplicarEdicaoOuRemocao({ msg, companyId, origem: "recebida" })
        ) {
          continue;
        }

        /*
         * A reação do CLIENTE. Também ANTES de contato e ticket: um polegar
         * numa conversa de três meses atrás não pode ressuscitar o
         * atendimento e jogá-lo na fila de quem está trabalhando.
         */
        if (await AplicarReacao({ msg, companyId, origem: "recebida" })) {
          continue;
        }

        const contactInfo = value.contacts?.find(
          (c: any) => c.wa_id === msg.from
        );
        const contactName = contactInfo?.profile?.name || msg.from;

        const contact = await CreateOrUpdateContactService({
          name: contactName,
          number: msg.from,
          isGroup: false,
          companyId,
          whatsappId: whatsapp.id
        });

        /*
         * A nota da pesquisa de satisfação. ANTES do FindOrCreateTicket, que
         * reabriria em `pending` o atendimento que acabou de ser finalizado —
         * e sem passar pela integração, senão o agente de IA responderia o
         * "5". Só consome a mensagem quando ela É a nota; o resto segue.
         */
        const pesquisa = await ResponderPesquisaDeSatisfacaoService({
          companyId,
          whatsapp,
          contact,
          msg
        });
        if (pesquisa.consumida) {
          continue;
        }

        const ticket = await FindOrCreateTicketService(
          contact,
          whatsapp.id,
          SOMAR_UMA_NAO_LIDA,
          companyId
        );

        /*
         * Escreveu no lugar da nota ("foi encerrado?", "não tive resposta"):
         * o atendimento reabre JÁ com o atendente que o finalizou, pelo mesmo
         * caminho do aceite (pausa o agente de IA, carimba a linha do tempo,
         * roda o gatilho "Atendimento aceito"). Sem isto ele caía em `pending`
         * com a IA acordada pela finalização — ver o serviço da pesquisa.
         * Falhar aqui não perde a mensagem: ela segue em `pending`, como antes.
         */
        const reabrirPara = pesquisa.reabrirPara ?? null;
        if (reabrirPara && ticket.status === "pending") {
          try {
            await UpdateTicketService({
              ticketData: { userId: reabrirPara },
              ticketId: ticket.id,
              companyId,
              actionUserId: null
            });
            await ticket.reload();
            logger.info(
              `[pesquisa] ticket ${ticket.id} reaberto para o atendente ${reabrirPara}: o cliente escreveu em vez de dar nota`
            );
          } catch (err: any) {
            logger.warn(
              `[pesquisa] nao reabri o ticket ${ticket.id} para o atendente ${reabrirPara}: ${err?.message}`
            );
          }
        }

        // De qual anúncio veio. A Meta manda isto UMA VEZ, junto da primeira
        // mensagem de quem clicou num Click-to-WhatsApp, e não existe endpoint
        // para consultar depois — o que não for gravado agora se perde, e com
        // ele a ligação entre o anúncio pago e a conversa. Vem antes de
        // persistir a mensagem de propósito: se a mensagem falhar, a origem
        // ainda fica registrada.
        await SaveTicketReferralService(ticket.id, companyId, msg.referral);

        const { body, media, dados, avisoDoCrm } = parseIncomingMessage(msg);

        let mediaUrl: string | undefined;
        /*
         * A mensagem de mídia nasce JÁ, sem o arquivo, e o download acontece
         * depois (no pós-processamento, abaixo). Antes o download vinha aqui,
         * antes de gravar: a foto, o áudio e o vídeo só apareciam no painel
         * quando o arquivo terminava de chegar da Meta — e com as 3 tentativas
         * de rede isso podia levar dezenas de segundos, segurando também as
         * mensagens seguintes do contato. A tela mostra "Carregando mídia"
         * enquanto `mediaUrl` está vazio e troca pelo arquivo quando chega o
         * `update`. Se o download falhar, vira texto, como sempre foi.
         */
        const midiaPendente = media?.mediaId ? media : null;
        let mediaType = midiaPendente ? midiaPendente.mediaType : "conversation";

        /*
         * O cliente respondeu uma mensagem específica.
         *
         * A Meta manda o wamid da citada em `context.id`, e até 2026-08-26
         * nada aqui olhava esse campo — a citação sumia, e o atendente lia
         * "não, esse não" sem ter como saber a que o cliente se referia.
         *
         * O vínculo só é gravado quando a mensagem citada EXISTE no banco: a
         * FK exige, e o cliente pode citar algo anterior à conexão (ou uma
         * mensagem cuja mídia falhou no download e nunca foi gravada). Nesse
         * caso a resposta entra sem citação, que é o que se sabe.
         */
        let quotedMsgId: string | undefined;
        // O texto da citada vai também ao agente de IA (ver `quoted` no
        // DispatchOfficialIntegration).
        let quoted: { body: string; fromMe: boolean } | undefined;
        const citadaId = msg?.context?.id;
        if (citadaId) {
          const citada = await Message.findByPk(String(citadaId));
          if (citada) {
            quotedMsgId = String(citadaId);
            quoted = { body: citada.body || "", fromMe: !!citada.fromMe };
          } else {
            logger.info(
              `[oficial] resposta a mensagem que o CRM não tem (${citadaId}) — ` +
                "gravada sem citação"
            );
          }
        }

        await CreateMessageService({
          messageData: {
            id: msg.id,
            ticketId: ticket.id,
            contactId: contact.id,
            body,
            fromMe: false,
            read: false,
            mediaType,
            mediaUrl,
            ...(quotedMsgId ? { quotedMsgId } : {}),
            // A localização traz nome e endereço; o resto não usa `dados`.
            ...(dados ? { dataJson: dados } : {})
          },
          companyId
        });

        await ticket.update({ lastMessage: body });

        /*
         * Daqui para baixo nada muda o que a tela mostra agora — a mensagem já
         * foi gravada e emitida. Origem, etiqueta orgânica, rateio e o aviso ao
         * agente de IA rodam numa fila PRÓPRIA do contato, fora da fila em que
         * esta mensagem foi gravada. Antes eles seguravam aquela fila: com o
         * agente lento (o aviso tem 3 tentativas de 15 s), a mensagem seguinte
         * do mesmo cliente esperava até 30 s para aparecer no painel. Na fila
         * própria a ordem continua (o agente recebe na ordem em que chegaram) e
         * a gravação das próximas não espera ninguém.
         */
        const nasceuAgora = !!ticket.getDataValue("nasceuAgora" as any);
        emFilaPorChave(`pos-oficial:${whatsapp.id}:${contact.id}`, async () => {
          if (midiaPendente) {
            const fileName = await downloadAndStoreMedia(
              whatsapp,
              midiaPendente.mediaId
            ).catch(err => {
              logger.warn(
                `[oficial] download da mídia ${midiaPendente.mediaId} falhou: ${err?.message || err}`
              );
              return null;
            });
            if (fileName) {
              mediaUrl = fileName;
            } else {
              mediaType = "conversation";
            }
            try {
              await Message.update(
                fileName ? { mediaUrl: fileName } : { mediaType: "conversation" },
                { where: { id: msg.id, companyId } }
              );
              const atualizada = await Message.findByPk(msg.id);
              if (atualizada) {
                getIO()
                  .to(atualizada.ticketId.toString())
                  .emit(`company-${companyId}-appMessage`, {
                    action: "update",
                    message: atualizada
                  });
              }
            } catch (err) {
              logger.error(
                `[oficial] não gravei a mídia da mensagem ${msg.id}: ${err}`
              );
            }
          }

          // De onde este lead veio. A landing page do cliente monta o wa.me com
          // um texto pronto ("Olá, vim do Google...") e ele chega como mensagem
          // comum — até 2026-08-19 o CRM o ignorava. A regra é a mesma nos cinco
          // canais; quem decide quais frases valem é o admin, na tela de Origem
          // dos leads. Nunca lança e não consulta o banco quando não casa.
          await DetectarOrigemDoLeadService(ticket.id, companyId, body);

          // Gatilho "Mensagem Recebida": dispara as automações da coluna em que
          // o card está. Best-effort e barato quando a empresa não usa o
          // gatilho (cache por empresa). Ver RunMessageReceivedAutomationsService.
          await RunMessageReceivedAutomationsService(ticket.id, companyId);

          // Sem origem nenhuma, o atendimento que ACABOU de nascer é orgânico. A
          // bandeira vem do FindOrCreateTicketService: rodar em toda mensagem
          // custaria duas consultas por mensagem para o mesmo resultado.
          await MarcarLeadOrganicoService(
            ticket.id,
            companyId,
            nasceuAgora,
            body
          );

          // Quem fica com este lead. Roda DEPOIS da origem e da etiqueta
          // orgânica de propósito: ele atribui o atendimento e emite socket,
          // então o card só aparece com dono quando já está classificado.
          //
          // A mesma bandeira `nasceuAgora` do orgânico: rateio é da PRIMEIRA
          // mensagem, e conversa reaberta não é redistribuída. Nunca lança.
          await DistribuirAtendimentoService(
            ticket.id,
            companyId,
            nasceuAgora
          );

          /*
           * Encaminha para a integração n8n/webhook da conexão (best-effort).
           *
           * Aviso que o CRM escreveu ("⚠️ O cliente enviou uma mensagem que o
           * WhatsApp oficial não entrega…") NÃO vai como está: é instrução
           * para o atendente, e o agente de IA a lia como fala do lead e
           * respondia "pode reenviar?" a quem tinha acabado de mandar texto
           * comum (2026-11-07, empresa 1, lead de anúncio). Vai no lugar o
           * marcador do WhatsApp Business (TEXTO_NAO_SUPORTADA_PARA_AGENTE),
           * que o agente cumprimenta no 1º contato e ignora no meio da
           * conversa: sem nada, o lead cuja 1ª mensagem a Meta não entrega
           * ficava sem resposta (2026-12-03, Protec). O painel segue
           * mostrando o aviso. O ECO da loja pelo celular (acima) continua
           * indo: lá o que importa ao agente é saber que um humano falou.
           */
          if (avisoDoCrm) {
            logger.info(
              `[oficial] aviso do CRM (${msg.type}) repassado ao agente como "não suportada" — mensagem ${msg.id}`
            );
          }
          await DispatchOfficialIntegration({
            whatsapp,
            ticket,
            contact,
            message: {
              id: msg.id,
              body: avisoDoCrm ? TEXTO_NAO_SUPORTADA_PARA_AGENTE : body,
              fromMe: false,
              mediaType: avisoDoCrm ? "conversation" : mediaType,
              mediaUrl: avisoDoCrm ? undefined : mediaUrl
            },
            raw: msg,
            quoted
          });
        }).catch(err =>
          logger.error(
            `[oficial] pós-processamento da mensagem ${msg.id}: ${err}`
          )
        );

        // NÃO marcamos a mensagem como lida na Cloud API.
        //
        // Em Coexistência o status de leitura sincroniza com o app WhatsApp
        // Business do celular: mandar o read receipt aqui apagava o contador
        // de não-lidas da conversa no aparelho assim que o webhook chegava —
        // antes de qualquer humano (ou a IA) ter olhado. O atendente perdia a
        // conversa de vista no celular.
        //
        // O preço é o cliente não receber mais o check azul vindo do CRM
        // (fica no "entregue"). Decisão do Fabio em 2026-07-27.
      } catch (err) {
        Sentry.captureException(err);
        logger.error(`Erro ao processar mensagem oficial recebida: ${err}`);
      }
    }
  }
};

export default HandleOfficialWebhook;
