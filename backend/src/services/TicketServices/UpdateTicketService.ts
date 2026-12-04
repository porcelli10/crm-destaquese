import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import moment from "moment";
import * as Sentry from "@sentry/node";
import CheckContactOpenTickets from "../../helpers/CheckContactOpenTickets";
import SetTicketMessagesAsRead from "../../helpers/SetTicketMessagesAsRead";
import { lidaSoPeloVendedor } from "../../helpers/lidaSoPeloVendedor";
import { getIO } from "../../libs/socket";
import Ticket from "../../models/Ticket";
import Queue from "../../models/Queue";
import ShowTicketService from "./ShowTicketService";
import ShowWhatsAppService from "../WhatsappService/ShowWhatsAppService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import FindOrCreateATicketTrakingService from "./FindOrCreateATicketTrakingService";
import GetTicketWbot from "../../helpers/GetTicketWbot";
import { verifyMessage } from "../WbotServices/wbotMessageListener";
import ListSettingsServiceOne from "../SettingServices/ListSettingsServiceOne"; //NOVO PLW DESIGN//
import DispatchTicketAcceptedWebhook from "./DispatchTicketAcceptedWebhook";
import DispatchAutomationWebhook from "./DispatchAutomationWebhook";
import RemoverEtiquetaDeSuporteService from "./RemoverEtiquetaDeSuporteService";
import MoverParaFechamentoAoGanharService from "./MoverParaFechamentoAoGanharService";
import { caixaDeFechamentoAtiva } from "./ColunaDeFechamentoAoFinalizarService";
import ResolverMotivoDeFinalizacaoService from "../TicketCloseReasonServices/ResolverMotivoDeFinalizacaoService";
import RegistrarEventoDoTicketService from "../TicketEventServices/RegistrarEventoDoTicketService";
import NotificarAtribuicaoService from "./NotificarAtribuicaoService";
import EnviarSaudacaoAoAceitarService from "./EnviarSaudacaoAoAceitarService";
import RodarAutomacaoAoAceitarService from "./RodarAutomacaoAoAceitarService";
import EnviarPesquisaDeSatisfacaoService from "../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService";
import ShowUserService from "../UserServices/ShowUserService"; //NOVO PLW DESIGN//
import { isNil } from "lodash";
import Whatsapp from "../../models/Whatsapp";
import { Op } from "sequelize";
import AppError from "../../errors/AppError";
import Company from "../../models/Company";
import { logger } from "../../utils/logger";
import { salaDeFila } from "../../libs/salasDeSocket";

interface TicketData {
  status?: string;
  userId?: number | null;
  queueId?: number | null;
  chatbot?: boolean;
  queueOptionId?: number;
  whatsappId?: string;
  useIntegration?: boolean;
  integrationId?: number | null;
  promptId?: number | null;
  // Por que o atendimento está sendo finalizado. Só olhados quando o status
  // alvo é `closed`.
  closeReasonId?: number | string | null;
  closeNote?: string | null;
}

interface Request {
  ticketData: TicketData;
  ticketId: string | number;
  companyId: number;
  actionUserId?: string | null;
  /*
   * De ONDE veio a ação, quando não é uma pessoa clicando no painel.
   *
   * Existe por causa de um caso medido: o atendente que responde pelo CELULAR
   * faz o ticket ser aceito (`AcceptTicketFromPhoneReply`), e o eco da
   * Coexistência não traz identidade nenhuma — das 41.210 respostas de celular
   * em 30 dias, ZERO têm `userId`. Sem isto, a linha do tempo escreveria
   * "Atendimento aceito" sem nome e sem explicação, justamente nas empresas em
   * que quase tudo é respondido pelo aparelho (na Tupã, 11.681 respostas pelo
   * celular contra 15 pelo CRM).
   *
   * Não é palpite sobre quem foi: é o que se SABE, que é o meio.
   */
  actionOrigin?: "phone" | "ai" | "system" | null;
  /*
   * Esta devolução para `pending` é um card ENTRANDO NA COLUNA SUPORTE.
   *
   * Muda duas coisas no ramo `open -> pending`, e as duas são o oposto do que
   * o botão Retornar quer:
   *
   * 1. **A etiqueta de Suporte FICA.** O Retornar a remove de propósito (ver
   *    abaixo), e aqui removê-la desfaria exatamente o que se pediu: a aba
   *    Suporte é `pending` COM a etiqueta.
   * 2. **O `ticket.returned` NÃO é despachado**, ou seja o agente de IA
   *    continua pausado. Mandar para o suporte é pedir uma PESSOA; acordar o
   *    robô para responder por cima da fila humana é o contrário do pedido.
   *
   * Quem põe isto é o `SetTicketKanbanColumnService`, a implementação única de
   * trocar de coluna.
   */
  paraFilaDeSuporte?: boolean;
  /*
   * Atribuir SEM mandar o agente de IA se calar.
   *
   * Todo caminho que dá dono a um atendimento despacha `ticket.accepted` (se
   * ele virou `open`) ou `ticket.assigned` (se já era aberto), e os dois
   * significam a mesma coisa para o agente: **pausar naquele contato**. Isso é
   * certo quando uma PESSOA aceitou ou recebeu a conversa — é o handoff.
   *
   * O rateio automático (`DistribuirAtendimentoService`) dá dono ao lead na
   * primeira mensagem, antes de qualquer humano entrar. Em 14 das 16 empresas
   * com agente é o robô que atende primeiro: sem esta bandeira, ligar o rateio
   * silenciaria a IA em **todo lead novo**, e o sintoma seria a operação
   * inteira parando de responder no dia do deploy. Cada empresa escolhe, no
   * interruptor `distribuicaoPausaAgente`.
   *
   * Suprime **só o webhook**. A linha do tempo, o socket, o popup de
   * atribuição e a saída da coluna Suporte continuam — o atendimento MUDOU, e
   * esconder isso da tela seria um segundo defeito.
   *
   * Mesma forma do `paraFilaDeSuporte` logo acima, que já suprime o
   * `ticket.returned` pelo motivo espelhado.
   */
  naoPausarAgente?: boolean;
  /*
   * Encerramento SEM a mensagem de encerramento da conexão (`complationMessage`).
   *
   * É o agente de IA finalizando a conversa que ele mesmo resolveu
   * (`FinalizarPelaIaViaApiService`): a despedida já foi dele, no tom da
   * conversa, e o texto fixo da conexão chegaria como uma segunda despedida,
   * fora de contexto — às vezes meia hora depois. Só suprime o texto: o resto
   * do encerramento (linha do tempo, socket, `ticket.closed`) segue igual.
   */
  semMensagemDeEncerramento?: boolean;
  /*
   * O popup de "atendimento atribuído a você", para quem RECEBEU.
   *
   * Mora aqui, e não em quem chama, porque atribuir tem DOIS caminhos — a
   * transferência manual e a ação "Vincular Responsável" da automação do
   * Kanban — e duas implementações do mesmo aviso divergiriam justamente no
   * silêncio: um caminho avisaria e o outro não, sem nada na tela dizendo
   * por quê.
   *
   * `ativo: false` é a caixa desmarcada na ação da automação. O interruptor
   * da EMPRESA é conferido dentro do serviço, junto do dado.
   */
  avisoDeAtribuicao?: { ativo?: boolean; automacao?: string | null };
  /*
   * Uma PESSOA clicou em Aceitar, e a saudação configurada deve sair.
   *
   * É opt-in explícito, e não uma dedução a partir de `actionUserId` ou de
   * `actionOrigin`, porque este mesmo ramo (`pending -> open`) é alcançado por
   * caminhos em que a apresentação seria errada ou constrangedora:
   *
   * | caminho | por que NÃO manda |
   * |---|---|
   * | `AcceptTicketFromPhoneReply` | o atendente já respondeu pelo aparelho; a saudação chegaria DEPOIS da resposta |
   * | `AssumirTicketAoResponderService` | idem, pelo painel — a pessoa acabou de escrever |
   * | `AssumirTicketAoEnviarTemplateService` | acabou de disparar um template para o mesmo cliente |
   * | `DistribuirAtendimentoService` | o rateio dá dono na 1ª mensagem, sem nenhum humano ter entrado |
   * | automação "Vincular Responsável" | ninguém clicou em nada |
   *
   * Com dedução, cada caminho novo que abrisse um atendimento nasceria
   * mandando mensagem ao cliente sem ninguém ter pedido; com opt-in, nasce
   * mudo e quem quiser a saudação a pede. Os três botões Aceitar do painel
   * mandam; o resto não. Mesma forma do `paraFilaDeSuporte` e do
   * `naoPausarAgente` acima.
   *
   * Um bundle antigo não manda a bandeira e simplesmente não vê a saudação —
   * que é o lado certo para degradar.
   */
  saudacaoAoAceitar?: boolean;
  /**
   * A devolução é a ação "Devolver ao agente" (2026-10-30). O motivo vai para
   * a linha do tempo (e é por ele que a venda fica com quem orçou), e a coluna
   * vai no `ticket.returned` como `toStep`: é ela que faz o agente importar a
   * fala do atendente antes de responder — sem ela o bot volta sem saber o
   * preço que foi passado.
   */
  devolucaoAoAgente?: {
    motivo: string;
    coluna?: string | null;
    /** Job de inatividade com `despausarAgenteIaResponde` ligado (2026-12-04). */
    iaResponde?: boolean;
  };
  /**
   * A caixa "Mover o card para a coluna de fechamento" do modal de finalizar
   * (2026-11-18). `true` move, `false` deixa o card onde está; ausente (aba
   * com bundle antigo, automação, fechamento por inatividade) vale a regra de
   * 06/11: só o motivo GANHO move.
   */
  moverParaFechamento?: boolean;
}

interface Response {
  ticket: Ticket;
  oldStatus: string;
  oldUserId: number | undefined;
}

const UpdateTicketService = async ({
  ticketData,
  ticketId,
  companyId,
  actionUserId = null,
  actionOrigin = null,
  paraFilaDeSuporte = false,
  naoPausarAgente = false,
  semMensagemDeEncerramento = false,
  avisoDeAtribuicao,
  saudacaoAoAceitar = false,
  devolucaoAoAgente,
  moverParaFechamento
}: Request): Promise<Response> => {
  /*
   * O motivo de finalização é resolvido AQUI, FORA do `try` — e isso é o ponto.
   *
   * O `catch` lá embaixo engole tudo: loga e devolve `undefined`. Um motivo
   * exigido e ausente cairia nele, o controller faria `const { ticket } = ...`
   * sobre `undefined` e o atendente veria um 500 sem explicação, com o
   * atendimento não finalizado. Aqui o `AppError` sobe inteiro e a tela mostra
   * a frase.
   *
   * Quem decide se é exigido é o serviço: a régua depende do interruptor da
   * empresa, de existir motivo cadastrado e de haver uma PESSOA por trás da
   * ação — o fechamento automático por inatividade não tem a quem perguntar.
   */
  const motivoDeFinalizacao =
    ticketData.status === "closed"
      ? await ResolverMotivoDeFinalizacaoService({
          companyId,
          closeReasonId: ticketData.closeReasonId,
          closeNote: ticketData.closeNote,
          actionUserId
        })
      : null;

  try {
    let { status } = ticketData;
    let { queueId, userId, whatsappId } = ticketData;
    let chatbot: boolean | null = ticketData.chatbot || false;
    let queueOptionId: number | null = ticketData.queueOptionId || null;
    let promptId: number | null = ticketData.promptId || null;
    let useIntegration: boolean | null = ticketData.useIntegration || false;
    let integrationId: number | null = ticketData.integrationId || null;

    const io = getIO();

    const ticket = await ShowTicketService(ticketId, companyId);
    const ticketTraking = await FindOrCreateATicketTrakingService({
      ticketId,
      companyId,
      whatsappId: ticket.whatsappId
    });

    if (isNil(whatsappId)) {
      // Card do Kanban pode não ter conexão (whatsappId nulo): não há o que
      // herdar, e `null.toString()` derrubava o encerramento do card.
      whatsappId = ticket.whatsappId ? ticket.whatsappId.toString() : null;
    }

    /*
     * Dar dono a um atendimento EM ESPERA é aceitá-lo (2026-10-28).
     *
     * Transferir (menu da conversa) e o campo "Responsável" do card do Kanban
     * mandam só `userId`. Num `pending` isso deixava o atendimento em espera
     * COM dono: continuava na aba Suporte (pending + etiqueta), a linha do
     * tempo escrevia "aceitou" e a Equipe de quem recebeu não o mostrava —
     * IBTECH, tickets 11967 e 192557 em 27/10.
     *
     * Só quando o status NÃO veio: quem quer o pendente com dono de propósito
     * (rateio com `distribuicaoStatus = pending`, a automação "Vincular
     * Responsável") manda `status` explícito. Grupo fica de fora: ele vive na
     * aba Grupos, que é `pending`, e aberto não apareceria em aba nenhuma.
     */
    if (
      status === undefined &&
      ticket.status === "pending" &&
      !isNil(userId) &&
      !ticket.isGroup
    ) {
      status = "open";
    }

    /*
     * Com "só marcar como lida quando o vendedor responder", transferir não
     * zera o contador — só a resposta, o botão "Marcar como lida" ou o ACEITE
     * (pedido do Fabio em 2026-11-25: quem clica em Aceitar assumiu a conversa
     * e já a está lendo). Aceite = uma pessoa tirando o atendimento da espera;
     * o rateio automático (`naoPausarAgente`, origem "system") dá dono na
     * primeira mensagem sem ninguém ter lido nada, e fica de fora.
     */
    const aceiteDePessoa =
      ticket.status === "pending" &&
      status === "open" &&
      !isNil(actionUserId) &&
      actionOrigin !== "system" &&
      !naoPausarAgente;
    if (aceiteDePessoa || !(await lidaSoPeloVendedor(companyId))) {
      await SetTicketMessagesAsRead(ticket);
    }

    const oldStatus = ticket.status;
    const oldUserId = ticket.user?.id;
    // O NOME de quem estava com o atendimento, copiado antes do update. A
    // linha do tempo guarda fotografia, não join: quem sai da equipe amanhã
    // não pode virar um espaço em branco no meio da conversa.
    const oldUserName = ticket.user?.name ?? null;
    const oldQueueId = ticket.queueId;

    if (
      oldStatus === "closed" ||
      (ticket.whatsappId != null && Number(whatsappId) !== ticket.whatsappId)
    ) {
      // let otherTicket = await Ticket.findOne({
      //   where: {
      //     contactId: ticket.contactId,
      //     status: { [Op.or]: ["open", "pending", "group"] },
      //     whatsappId
      //   }
      // });
      // if (otherTicket) {
      //     otherTicket = await ShowTicketService(otherTicket.id, companyId)

      //     await ticket.update({status: "closed"})

      //     io.to(oldStatus).emit(`company-${companyId}-ticket`, {
      //       action: "delete",
      //       ticketId: ticket.id
      //     });

      //     return { ticket: otherTicket, oldStatus, oldUserId }
      // }
      await CheckContactOpenTickets(ticket.contact.id, whatsappId);
      chatbot = null;
      queueOptionId = null;
    }

    if (status !== undefined && ["closed"].indexOf(status) > -1) {
      /*
       * O motivo é gravado ANTES de qualquer outra coisa deste ramo, e não
       * junto do `ticket.update` do status lá embaixo.
       *
       * (A avaliação herdada do atendechat, `userRating`, mandava a pergunta
       * e RETORNAVA aqui, segurando o ticket aberto até a nota — que só o
       * Baileys sabia ler. Saiu em 20/10/2026: a pesquisa de satisfação de
       * hoje sai DEPOIS de finalizar, ver EnviarPesquisaDeSatisfacaoService.)
       */
      if (motivoDeFinalizacao) {
        await ticket.update(motivoDeFinalizacao as any);
      }

      // Sem conexão (card de Kanban avulso) não há canal para avaliação nem
      // mensagem de encerramento — apenas finaliza o card.
      const wapp = ticket.whatsappId
        ? await ShowWhatsAppService(ticket.whatsappId, companyId)
        : null;
      const complationMessage = wapp?.complationMessage;

      if (!semMensagemDeEncerramento && !isNil(complationMessage) && complationMessage !== "") {
        const body = `\u200e${complationMessage}`;
        await SendWhatsAppMessage({ body, ticket, autor: AUTOR_SISTEMA });
      }
      await ticket.update({
        promptId: null,
        integrationId: null,
        useIntegration: false,
        typebotStatus: false,
        typebotSessionId: null
      })

      ticketTraking.finishedAt = moment().toDate();
      ticketTraking.whatsappId = ticket.whatsappId;
      ticketTraking.userId = ticket.userId;

      /*    queueId = null;
            userId = null; */
    }

    if (queueId !== undefined && queueId !== null) {
      ticketTraking.queuedAt = moment().toDate();
    }

    const settingsTransfTicket = await ListSettingsServiceOne({ companyId: companyId, key: "sendMsgTransfTicket" });

    if (settingsTransfTicket?.value === "enabled") {
      // Mensagem de transferencia da FILA
      if (oldQueueId !== queueId && oldUserId === userId && !isNil(oldQueueId) && !isNil(queueId)) {

        const {language} = await Company.findByPk(companyId);
        const queue = await Queue.findByPk(queueId);
        const wbot = await GetTicketWbot(ticket);

        const translatedMessage = {
          'pt': "*Mensagem automática*:\nVocê foi transferido para o departamento *" + queue?.name + "*\naguarde, já vamos te atender!",
          'en': "*Automatic message*:\nYou have been transferred to the *" + queue?.name + "* department\nplease wait, we'll assist you soon!",
          'es': "*Mensaje automático*:\nHas sido transferido al departamento *" + queue?.name + "*\npor favor espera, ¡te atenderemos pronto!"
        }

        const queueChangedMessage = await wbot.sendMessage(
          `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
          {
            text: translatedMessage[language]
          }
        );
        await verifyMessage(queueChangedMessage, ticket, ticket.contact);
      }
      else
        // Mensagem de transferencia do ATENDENTE
        if (oldUserId !== userId && oldQueueId === queueId && !isNil(oldUserId) && !isNil(userId)) {

          const {language} = await Company.findByPk(companyId);
          const wbot = await GetTicketWbot(ticket);
          const nome = await ShowUserService(ticketData.userId);

          const translatedMessage = {
              'pt': "*Mensagem automática*:\nFoi transferido para o atendente *" + nome.name + "*\naguarde, já vamos te atender!",
              'en': "*Automatic message*:\nYou have been transferred to agent *" + nome.name + "*\nplease wait, we'll assist you soon!",
              'es': "*Mensaje automático*:\nHas sido transferido al agente *" + nome.name + "*\npor favor espera, ¡te atenderemos pronto!"
          }

          const queueChangedMessage = await wbot.sendMessage(
            `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
            {
              text: translatedMessage[language]
            }
          );
          await verifyMessage(queueChangedMessage, ticket, ticket.contact);
        }
        else
          // Mensagem de transferencia do ATENDENTE e da FILA
          if (oldUserId !== userId && !isNil(oldUserId) && !isNil(userId) && oldQueueId !== queueId && !isNil(oldQueueId) && !isNil(queueId)) {

            const {language} = await Company.findByPk(companyId);
            const wbot = await GetTicketWbot(ticket);
            const queue = await Queue.findByPk(queueId);
            const nome = await ShowUserService(ticketData.userId);

            const translatedMessage = {
              'pt': "*Mensagem automática*:\nVocê foi transferido para o departamento *" + queue?.name + "* e contará com a presença de *" + nome.name + "*\naguarde, já vamos te atender!",
              'en': "*Automatic message*:\nYou have been transferred to the *" + queue?.name + "* department and will be assisted by *" + nome.name + "*\nplease wait, we'll assist you soon!",
              'es': "*Mensaje automático*:\nHas sido transferido al departamento *" + queue?.name + "* y serás atendido por *" + nome.name + "*\npor favor espera, ¡te atenderemos pronto!"
            }

            const queueChangedMessage = await wbot.sendMessage(
              `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
              {
                text: translatedMessage[language]
              }
            );
            await verifyMessage(queueChangedMessage, ticket, ticket.contact);
          } else
            if (oldUserId !== undefined && isNil(userId) && oldQueueId !== queueId && !isNil(queueId)) {

              const {language} = await Company.findByPk(companyId);
              const queue = await Queue.findByPk(queueId);
              const wbot = await GetTicketWbot(ticket);

              const translatedMessage = {
                'pt': "*Mensagem automática*:\nVocê foi transferido para o departamento *" + queue?.name + "*\naguarde, já vamos te atender!",
                'en': "*Automatic message*:\nYou have been transferred to the *" + queue?.name + "* department\nplease wait, we'll assist you soon!",
                'es': "*Mensaje automático*:\nHas sido transferido al departamento *" + queue?.name + "*\npor favor espera, ¡te atenderemos pronto!"
              }

              const queueChangedMessage = await wbot.sendMessage(
                `${ticket.contact.number}@${ticket.isGroup ? "g.us" : "s.whatsapp.net"}`,
                {
                  text: translatedMessage[language]
                }
              );
              await verifyMessage(queueChangedMessage, ticket, ticket.contact);
            }
    }

    await ticket.update({
      status,
      queueId,
      userId,
      whatsappId,
      chatbot,
      queueOptionId,
      // Alguém mexeu no atendimento (aceitou, transferiu, respondeu): ele
      // deixou de ser só uma conversa importada do celular. Sem isto, um
      // atendimento real ficaria fora dos Relatórios e do Dashboard só porque
      // começou como histórico — e o erro cresceria sozinho, um por cliente
      // que voltasse a escrever.
      importedHistory: false,
      // Por onde foi assumido — o card do Kanban mostra a foto de quem assumiu,
      // ou "Assumido no WA" quando foi pelo aparelho (não se sabe quem).
      // Voltar para a fila apaga; finalizar mantém, o card fechado segue
      // mostrando quem atendeu.
      //
      // 2026-10-17: ticket `open` SEM dono que ganha dono (responder pelo
      // painel assume — `AssumirTicketAoResponderService`) também é um aceite.
      ...(status === "open" &&
      (oldStatus !== "open" || (isNil(oldUserId) && !isNil(userId)))
        ? { acceptedVia: actionOrigin || "crm" }
        : status === "pending"
        ? { acceptedVia: null }
        : {})
    });

    await ticket.reload();

    if (status !== undefined && ["pending"].indexOf(status) > -1) {
      ticketTraking.update({
        whatsappId,
        queuedAt: moment().toDate(),
        startedAt: null,
        userId: null
      });
    }

    if (status !== undefined && ["open"].indexOf(status) > -1) {
      ticketTraking.update({
        startedAt: moment().toDate(),
        ratingAt: null,
        rated: false,
        whatsappId,
        userId: ticket.userId
      });
    }

    await ticketTraking.save();

    /*
     * REABRIR um atendimento finalizado (closed -> open) = uma pessoa voltou a
     * atender: o agente de IA PAUSA, igual ao aceite. Regra do Fabio (12/11):
     * finalizar solta o agente; a loja voltar a falar reabre e pausa; só
     * finalizar de novo (ou uma automação) solta.
     *
     * Antes, esta transição não mandava NADA ao agente. O campo de resposta do
     * painel só libera com o ticket aberto, então a pessoa clicava em Reabrir
     * e respondia num atendimento que já tinha dono — o `assumirAoResponder`
     * também não agia. O agente via a fala solta, com o atendimento
     * encerrado, e pausava só 2 h: medido em 7 dias (até 12/11), 220 falas da
     * loja depois de finalizar sem aceite nenhum, 147 delas assinadas pelo
     * painel (iBtech, RC Tech, Maxtec, Planalto...).
     *
     * Só pessoa chega aqui: o painel (TicketController). O eco do celular
     * passa antes pelo FindOrCreateTicketService (closed -> pending) e o
     * aceite dele sai pelo ramo pending -> open abaixo; automação nenhuma
     * reabre para `open`. `naoPausarAgente` segue valendo.
     */
    if (oldStatus === "closed" && status === "open" && !naoPausarAgente) {
      DispatchTicketAcceptedWebhook(ticket, companyId);
    }

    // Ticket aceito (pending -> open): dispara webhook externo (best-effort),
    // ex.: pausar um agente de IA para o número do cliente.
    if (oldStatus === "pending" && status === "open") {
      // `naoPausarAgente` é o rateio automático dando dono ao lead antes de
      // qualquer humano entrar na conversa — ver a bandeira lá em cima.
      if (!naoPausarAgente) {
        DispatchTicketAcceptedWebhook(ticket, companyId);
      }

      /*
       * Aceitar TIRA a etiqueta Suporte (2026-10-28, decisão do Fabio).
       *
       * Histórico: 08-18 não tirava; 08-21 tirava; 09-30 tirava só com etapa
       * anterior; 10-17 de manhã voltou a NÃO tirar — enquanto Suporte era
       * COLUNA, tirar devolvia o card a "Agendado" e lia como "a conversa
       * sumiu da coluna" (Silvano/SG Case). Na tarde de 10-17 o Suporte virou
       * ETIQUETA (`kanban = 0` nas 62 empresas, medido em 10-28): tirá-la não
       * move o card de coluna nenhuma. Ficando, o atendimento já com dono
       * seguia mostrando "Suporte" na Equipe e no Kanban — a IBTECH leu isso
       * como "foi para a Equipe e continuou no Suporte" (Lauro, ticket 213327).
       *
       * Vale para os três aceites: botão, resposta pelo painel e pelo celular.
       * `manterSeFicarSemEtapa` protege empresa que algum dia volte a ter
       * Suporte como coluna: sem etapa para onde voltar, o card fica.
       * Falhar não desfaz o aceite.
       */
      // A etiqueta que o card TINHA: as automações penduradas nela rodam no
      // aceite (abaixo), mesmo com ela já fora do ticket.
      let etiquetaDeSuporteId: number | null = null;
      try {
        const saida = await RemoverEtiquetaDeSuporteService({
          ticketId: ticket.id,
          companyId,
          manterSeFicarSemEtapa: true
        });
        etiquetaDeSuporteId = saida.estavaNoSuporte?.tagId ?? null;
      } catch (err: any) {
        logger.warn(
          `[suporte] nao tirei o ticket ${ticket.id} da fila de suporte ao aceitar: ${err?.message}`
        );
      }

      /*
       * A linha do tempo pendura nos MESMOS `if` que decidem o webhook, de
       * propósito. Com uma régua própria, um dia o agente de IA seria pausado
       * sem que a conversa mostrasse por quê — ou o contrário. A pergunta
       * "isto é um aceite?" precisa ter uma resposta só.
       */
      RegistrarEventoDoTicketService({
        ticketId: ticket.id,
        companyId,
        type: "accepted",
        // O DONO novo vem primeiro: com "Escolher o atendente ao aceitar"
        // ligado, quem clica é o login do balcão e quem aceita é a pessoa
        // escolhida. No aceite comum os dois são o mesmo.
        userId: ticket.userId || Number(actionUserId) || null,
        payload: { userName: ticket.user?.name ?? null, via: actionOrigin }
      });

      /*
       * Gatilho "Atendimento aceito" das automações da coluna. O `system` fica
       * de fora: é o rateio automático e a ação "Vincular Responsável" dando
       * dono ao lead — ninguém aceitou nada, e a própria automação que atribui
       * dispararia outra. Sem `await`: o serviço nunca rejeita.
       */
      if (actionOrigin !== "system") {
        RodarAutomacaoAoAceitarService({
          ticketId: ticket.id,
          companyId,
          pipelineId: ticket.pipelineId ?? null,
          actionUserId: Number(actionUserId) || null,
          etiquetaDeSuporteId
        });
      }

      /*
       * A apresentação do atendente ao cliente ("meu nome é Hellen e vou
       * prosseguir com seu atendimento").
       *
       * Só quando quem chamou PEDIU — ver a bandeira `saudacaoAoAceitar` lá em
       * cima, e a tabela de caminhos que não a mandam.
       *
       * **Sem `await`, de propósito.** A resposta do `PUT /tickets/:id` é o
       * que destrava a tela de quem clicou; esperar a volta da Meta poria o
       * botão Aceitar para pensar. O balão aparece pelo socket, como qualquer
       * mensagem. O serviço NUNCA rejeita (a garantia mora dentro dele), então
       * não há promessa solta capaz de derrubar o processo.
       */
      if (saudacaoAoAceitar) {
        EnviarSaudacaoAoAceitarService({
          ticket,
          companyId,
          // Quem se apresenta é o DONO do atendimento, não quem clicou: na
          // loja de um computador só ("Escolher o atendente ao aceitar") o
          // clique é do login do balcão, e a saudação tem de levar o nome e o
          // texto próprio (`Users.acceptGreeting`) de quem vai atender.
          userId: ticket.userId || Number(actionUserId) || null
        });
      }
    } else if (
      status !== "closed" &&
      ticket.userId &&
      ticket.userId !== oldUserId
    ) {
      /*
       * Ticket transferido para outro atendente: mantém o agente de IA pausado
       * e informa quem passou a ser o responsável.
       *
       * `status !== "closed"` é o que impede o evento de sair num
       * ENCERRAMENTO. Os dois botões de finalizar mandam `userId: <quem
       * clicou>` junto do `status: closed`, então quem fecha um atendimento
       * que era de outra pessoa — ou que não tinha dono — casava nesta condição,
       * e o CRM anunciava uma TRANSFERÊNCIA num atendimento que estava acabando.
       *
       * O estrago não é o evento a mais: `ticket.assigned` manda o agente de IA
       * **pausar** e o `ticket.closed` logo abaixo manda **retomar**. Os dois
       * saem sem `await`, em paralelo, e chegam na ordem que a rede decidir —
       * medido na produção em 2026-08-20, três segundos de diferença. Chegando
       * o "pausar" por último, o agente fica mudo num atendimento fechado, e a
       * próxima mensagem do cliente reabre a conversa sem ninguém para
       * responder.
       */
      // Idem do aceite acima: o rateio automático atribui sem pedir ao agente
      // que se cale, quando a empresa escolheu assim.
      if (!naoPausarAgente) {
        DispatchAutomationWebhook(
          companyId,
          {
            event: "ticket.assigned",
            number: ticket.contact?.number,
            contactName: ticket.contact?.name,
            ticketId: ticket.id,
            ticketUuid: ticket.uuid,
            queueId: ticket.queueId,
            userId: ticket.userId,
            whatsappId: ticket.whatsappId,
            companyId
          },
          ticket.whatsappId
        );
      }

      /*
       * 2026-10-17: ticket aberto SEM dono que ganha o primeiro dono não foi
       * transferido de ninguém — foi ASSUMIDO (responder pelo painel, rateio).
       * A linha do tempo escreve "aceito", como no botão Aceitar; o webhook
       * acima continua sendo o `ticket.assigned` (pausa o agente igual).
       */
      if (isNil(oldUserId)) {
        RegistrarEventoDoTicketService({
          ticketId: ticket.id,
          companyId,
          type: "accepted",
          userId: ticket.userId || Number(actionUserId) || null,
          payload: { userName: ticket.user?.name ?? null, via: actionOrigin }
        });
      } else {
        RegistrarEventoDoTicketService({
          ticketId: ticket.id,
          companyId,
          type: "transferred",
          // Quem MOVEU, que não é necessariamente nenhum dos dois lados: o
          // supervisor passa o atendimento de uma pessoa para outra.
          userId: Number(actionUserId) || null,
          payload: {
            fromUserId: oldUserId ?? null,
            fromUserName: oldUserName,
            toUserId: ticket.userId ?? null,
            toUserName: ticket.user?.name ?? null
          }
        });
      }
    }

    /*
     * Ticket DEVOLVIDO PARA A FILA (open -> pending, botão "Retornar").
     *
     * Existe desde 2026-08-17 porque era um buraco: quem aceita pausa o agente
     * de IA (`ticket.accepted`) e quem encerra o retoma (`ticket.closed`) —
     * mas devolver para a fila não mandava evento nenhum. O atendente saía do
     * atendimento, ninguém assumia, e o agente continuava pausado: o cliente
     * escrevia e não recebia resposta de humano NEM de robô.
     *
     * A condição é a transição `open -> pending`, e não `status === "pending"`
     * solto: é isso que o botão faz. Um `pending` que já era `pending` (troca
     * de fila na espera, por exemplo) não é devolução e não deve mexer no
     * agente.
     *
     * `userId` vai NULO de propósito — é o estado real depois da devolução,
     * ninguém está com o ticket. Quem devolveu vai em `previousUserId`, que é
     * a informação que o consumidor precisa para saber de quem foi a ação.
     */
    if (oldStatus === "open" && status === "pending") {
      /*
       * Devolver para a fila também tira o ticket da fila de **Suporte**.
       *
       * A aba "Suporte" da lista de atendimentos é `pending` COM a etiqueta
       * "Suporte", e "Aguardando" é `pending` SEM ela. Até 2026-08-18 o
       * Retornar mexia só em `status` e `userId`: o atendimento voltava para
       * `pending`, mas com a etiqueta intacta reaparecia em Suporte — nunca em
       * Aguardando. Quem devolveu via o ticket voltar para a mesma fila de
       * onde tinha acabado de tirá-lo.
       *
       * **Só a etiqueta de Suporte.** As outras colunas do Kanban são etapas
       * do funil ("Agendado", "Serviço finalizado"), e apagá-las aqui jogaria
       * fora onde o lead estava.
       *
       * Best-effort: falhar nisto NÃO pode impedir a devolução. Ticket na aba
       * errada é um incômodo; um botão que não funciona é um atendimento preso
       * com quem já saiu.
       */
      /*
       * ...MENOS quando a devolução É a entrada na coluna Suporte.
       *
       * Aí a etiqueta é o ponto: sem ela o atendimento cai em FixIA, e o card
       * que alguém acabou de arrastar para Suporte não aparece na aba Suporte.
       * Era esse o buraco — arrastar punha a etiqueta e deixava o status em
       * `open` (Equipe), e devolver punha `pending` e tirava a etiqueta
       * (FixIA). Nenhum dos dois chegava na aba.
       */
      if (!paraFilaDeSuporte) {
        try {
          await RemoverEtiquetaDeSuporteService({
            ticketId: ticket.id,
            companyId
          });
        } catch (err: any) {
          logger.warn(
            `[suporte] nao tirei o ticket ${ticket.id} da fila de suporte ao devolver: ${err?.message}`
          );
        }
      }

      /*
       * Origem "system" quer dizer que NENHUMA pessoa devolveu — hoje é o job
       * que despausa o agente depois de horas sem interação
       * (`DespausarAgenteInativoService`).
       *
       * Nesse caso o autor tem de ficar NULO. O fallback para `oldUserId`
       * creditaria a devolução a quem estava com o atendimento, e a conversa
       * escreveria "Fulano devolveu o atendimento para a fila" num momento em
       * que o Fulano não fez nada — é a mesma armadilha que a automação
       * "Vincular Responsável" já obrigou a tratar no aceite.
       *
       * `previousUserName` continua no payload: quem ESTAVA com o atendimento
       * é informação legítima, e é a fotografia que sobrevive ao usuário
       * apagado.
       */
      const devolvidoPeloSistema = actionOrigin === "system";

      RegistrarEventoDoTicketService({
        ticketId: ticket.id,
        companyId,
        type: "returned",
        // Quem devolveu. `ticket.userId` já é nulo aqui — é o estado depois da
        // devolução, e usá-lo deixaria o evento sem autor nenhum.
        userId: devolvidoPeloSistema
          ? null
          : Number(actionUserId) || oldUserId || null,
        payload: {
          previousUserId: oldUserId ?? null,
          previousUserName: oldUserName,
          via: actionOrigin,
          ...(devolucaoAoAgente ? { motivo: devolucaoAoAgente.motivo } : {})
        }
      });

      /*
       * O `ticket.returned` RETOMA o agente de IA — e é por isso que ele NÃO
       * sai quando a devolução é a entrada na coluna Suporte.
       *
       * Mandar para o suporte é pedir uma PESSOA. Acordar o robô para
       * responder por cima de uma fila humana é o oposto do pedido, e o card
       * ficaria na coluna Suporte com a IA conversando ao mesmo tempo.
       *
       * O atendimento não fica órfão para sempre: o
       * `DespausarAgenteInativoService` devolve e retoma a IA depois de horas
       * sem interação, que é a rede de segurança para ninguém pegar a fila.
       */
      if (!paraFilaDeSuporte) {
        DispatchAutomationWebhook(companyId, {
          event: "ticket.returned",
          number: ticket.contact?.number,
          contactName: ticket.contact?.name,
          ticketId: ticket.id,
          ticketUuid: ticket.uuid,
          queueId: ticket.queueId,
          userId: ticket.userId ?? null,
          previousUserId: oldUserId ?? null,
          whatsappId: ticket.whatsappId,
          companyId,
          ...(devolucaoAoAgente?.coluna ? { toStep: devolucaoAoAgente.coluna } : {}),
          // "inatividade" = job de despausa: o agente solta a pausa e espera o
          // cliente chamar, sem puxar conversa (2026-11-30).
          ...(devolucaoAoAgente?.motivo ? { motivoDevolucao: devolucaoAoAgente.motivo } : {}),
          // A empresa ligou "A IA responde o cliente que ficou esperando": o
          // agente responde o pendente (ou transfere para o Suporte) em vez de
          // só soltar a pausa (2026-12-04).
          ...(devolucaoAoAgente?.iaResponde ? { iaRespondeNaDevolucao: true } : {})
        }, ticket.whatsappId);
      }
    }

    // Ticket encerrado: dispara webhook externo (best-effort), ex.: retomar o
    // agente de IA para o número do cliente.
    if (status === "closed" && oldStatus !== "closed") {
      /*
       * Finalizar TAMBÉM tira o atendimento da coluna Suporte.
       *
       * > Isto INVERTE a decisão de 2026-08-21, que dizia que finalizar não
       * > mexia na etiqueta porque "o atendimento encerrado guarda onde estava
       * > e ninguém mais vai mover aquele card". Decisão do Fabio em
       * > 2026-08-25, depois de a coluna virar depósito.
       *
       * Medido no dia: **244 cards na coluna Suporte e 169 deles (69%) já
       * fechados**. Na Loja Conectados eram 46 cards e **os 46 fechados** —
       * uma coluna chamada Suporte anunciando 46 pessoas na fila quando não
       * havia nenhuma. O Relatório dizia 0 parados, e 0 era a verdade; quem
       * mentia era o quadro.
       *
       * A informação de que o atendimento passou pelo suporte não se perde:
       * ela está na linha do tempo (`TicketEvents`) desde 2026-08-21.
       *
       * **Só a etiqueta de Suporte**, como no aceite e na devolução: as outras
       * colunas são etapas do funil ("Agendado", "Fechado"), e apagá-las aqui
       * jogaria fora onde o lead estava.
       *
       * Best-effort: falhar nisto não pode impedir o encerramento.
       */
      try {
        await RemoverEtiquetaDeSuporteService({
          ticketId: ticket.id,
          companyId
        });
      } catch (err: any) {
        logger.warn(
          `[suporte] nao tirei o ticket ${ticket.id} da coluna de suporte ao finalizar: ${err?.message}`
        );
      }

      /*
       * Finalizou com motivo GANHO: o card vai para a coluna de fechamento
       * (2026-11-06). Antes disso a venda só existia no motivo, e tudo que lê
       * a coluna — relatório do grupo, conversão, comissão, Caixa — não a via.
       * Só quando o motivo veio NESTA finalização: o fechamento automático por
       * inatividade não tem motivo e não pode promover a venda um card que
       * carrega o "Ganho" de um atendimento anterior. Nunca lança.
       */
      /*
       * A caixa do modal (2026-11-18) decide quando veio: marcada move com
       * qualquer motivo, desmarcada não move nem com GANHO.
       *
       * A caixa é por empresa e NASCE DESLIGADA (2026-11-19). Onde está off, o
       * que o cliente mandou é IGNORADO (`moverEfetivo = undefined`) e a empresa
       * volta ao comportamento de antes dela: só o GANHO move o card. Gatear no
       * servidor, e não só esconder a caixa, protege contra bundle antigo e
       * chamada direta à API mandando `moverParaFechamento` numa empresa off.
       */
      const caixaAtiva = await caixaDeFechamentoAtiva(companyId);
      const moverEfetivo = caixaAtiva ? moverParaFechamento : undefined;
      if (
        moverEfetivo === true ||
        (moverEfetivo === undefined && motivoDeFinalizacao?.closeReasonId)
      ) {
        await MoverParaFechamentoAoGanharService({
          ticket: {
            id: ticket.id,
            pipelineId: ticket.pipelineId ?? null,
            closeReasonId: motivoDeFinalizacao?.closeReasonId ?? null
          },
          companyId,
          actionUserId: Number(actionUserId) || null,
          forcar: moverEfetivo === true
        });
      }

      RegistrarEventoDoTicketService({
        ticketId: ticket.id,
        companyId,
        type: "closed",
        userId: Number(actionUserId) || null,
        payload: {
          // O nome do motivo COPIADO, e não o id: desativar um motivo amanhã
          // não pode apagar a explicação de um atendimento já encerrado. É o
          // mesmo raciocínio de `Tickets.closeReason`, de onde ele sai.
          closeReason: ticket.closeReason ?? null,
          closeNote: ticket.closeNote ?? null,
          userName: ticket.user?.name ?? null,
          via: actionOrigin
        }
      });

      /*
       * A pesquisa de satisfação, DEPOIS de tudo do encerramento. Quem foi
       * avaliado é quem estava com o atendimento antes de finalizar. Sem
       * `await`: esperar a Meta seguraria o botão Finalizar, e o serviço
       * nunca rejeita.
       */
      EnviarPesquisaDeSatisfacaoService({
        ticket,
        companyId,
        actionUserId,
        atendenteId: oldUserId ?? ticket.userId ?? null,
        atendenteNome: oldUserName ?? ticket.user?.name ?? null
      });

      DispatchAutomationWebhook(companyId, {
        event: "ticket.closed",
        number: ticket.contact?.number,
        contactName: ticket.contact?.name,
        ticketId: ticket.id,
        ticketUuid: ticket.uuid,
        queueId: ticket.queueId,
        userId: ticket.userId,
        whatsappId: ticket.whatsappId,
        companyId
      }, ticket.whatsappId);
    }

    if (ticket.status !== oldStatus || ticket.user?.id !== oldUserId) {

      /*
       * Este "delete" quer dizer "tire o card DESTA lista", não "o ticket foi
       * apagado": ele vai só para as salas do status ANTIGO, para a aba de
       * onde o atendimento saiu parar de mostrá-lo. O ticket continua vivo, e
       * o "update" logo abaixo o entrega já no painel novo.
       *
       * O "motivo" existe porque quem está com a CONVERSA aberta escuta o
       * mesmo canal. Sem ele, aceitar um atendimento expulsava o próprio
       * atendente da conversa que ele acabara de aceitar: a lista ia para
       * Atendendo e a direita voltava para "Selecione um ticket". Quem apaga
       * de verdade é o DELETE /tickets/:id, que emite sem motivo nenhum.
       */
      io.to(`company-${companyId}-${oldStatus}`)
        .to(salaDeFila(ticket.companyId, ticket.queueId, oldStatus))
        .to(`user-${oldUserId}`)
        .emit(`company-${companyId}-ticket`, {
          action: "delete",
          ticketId: ticket.id,
          motivo: "mudouDePainel"
        });
    }

    /*
     * O popup para quem RECEBEU o atendimento.
     *
     * Fica DEPOIS do `reload`, e não junto do `ticket.update`: o aviso
     * carrega o nome do contato e o da conexão, e antes do reload eles
     * ainda são os do estado anterior.
     *
     * A condição é a mesma que o `delete`/`update` acima já usam para saber
     * que o dono mudou. Quem faz a ação nunca é avisado — isso é decidido
     * dentro do serviço, junto do interruptor da empresa.
     */
    if (ticket.userId && ticket.userId !== oldUserId) {
      NotificarAtribuicaoService({
        ticket,
        companyId,
        actionUserId: Number(actionUserId) || null,
        automacao: avisoDeAtribuicao?.automacao ?? null,
        ativo: avisoDeAtribuicao?.ativo !== false
      });
    }

    io.to(`company-${companyId}-${ticket.status}`)
      .to(`company-${companyId}-notification`)
      .to(salaDeFila(ticket.companyId, ticket.queueId, ticket.status))
      .to(salaDeFila(ticket.companyId, ticket.queueId, "notification"))
      .to(ticketId.toString())
      .to(`user-${ticket?.userId}`)
      .to(`user-${oldUserId}`)
      .emit(`company-${companyId}-ticket`, {
        action: "update",
        ticket
      });

    return { ticket, oldStatus, oldUserId };
  } catch (err) {
    Sentry.captureException(err);
    // Sem este log, qualquer falha aqui era invisível: o catch engolia o erro,
    // a função devolvia undefined e quem chamou seguia como se tivesse dado
    // certo. Um ticket que não muda de status por causa disso não deixava
    // rastro nenhum nos logs — foi exatamente o que travou a investigação de
    // 2026-07-30 sobre o aceite pelo celular.
    logger.error(
      `UpdateTicketService falhou (ticket ${ticketId}, empresa ${companyId}, alvo ${JSON.stringify(
        ticketData
      )}): ${err}`
    );
  }
};

export default UpdateTicketService;
