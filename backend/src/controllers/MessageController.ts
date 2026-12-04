import { usuarioVeTodas } from "../helpers/podeVerTodasAsConversas";
import { Request, Response } from "express";
import AppError from "../errors/AppError";
import { temMidiaNoEnvio } from "../helpers/temMidiaNoEnvio";
import { limparMidiaDoEnvioFalho } from "../helpers/apagarUploadNaoEnviado";
import { prepararMidiaParaEnvio } from "../helpers/prepararMidiaParaEnvio";

import SetTicketMessagesAsRead from "../helpers/SetTicketMessagesAsRead";
import { lidaSoPeloVendedor } from "../helpers/lidaSoPeloVendedor";
import { getIO } from "../libs/socket";
import TranscreverAudioService, {
  transcricaoDisponivel
} from "../services/TranscricaoServices/TranscreverAudioService";
import Message from "../models/Message";
import Ticket from "../models/Ticket";
import Contact from "../models/Contact";
import Queue from "../models/Queue";
import User from "../models/User";
import Whatsapp from "../models/Whatsapp";
import formatBody from "../helpers/Mustache";
import { logger } from "../utils/logger";

import ListMessagesService from "../services/MessageServices/ListMessagesService";
import SearchMessagesService from "../services/MessageServices/SearchMessagesService";
import MidiasDaConversaService from "../services/MessageServices/MidiasDaConversaService";
import ShowTicketService from "../services/TicketServices/ShowTicketService";
import FindOrCreateTicketService, {
  MANTER_NAO_LIDAS
} from "../services/TicketServices/FindOrCreateTicketService";
import UpdateTicketService from "../services/TicketServices/UpdateTicketService";
import DeleteWhatsAppMessage from "../services/WbotServices/DeleteWhatsAppMessage";
import {
  apagarMensagemUazapi,
  editarMensagemUazapi
} from "../services/UazapiServices/ApagarOuEditarMensagemUazapi";
import SendWhatsAppMedia from "../services/WbotServices/SendWhatsAppMedia";
import SendWhatsAppMessage from "../services/WbotServices/SendWhatsAppMessage";
import AssumirTicketAoResponderService from "../services/TicketServices/AssumirTicketAoResponderService";
import ComandoEncerrarService from "../services/TicketServices/ComandoEncerrarService";
import { AUTOR_IA } from "../helpers/autorDaMensagem";
import {
  assinarTextoDoAgente,
  CHAVE_ASSINAR_AGENTE,
  CHAVE_NOME_DO_AGENTE
} from "../helpers/assinaturaDoAgente";
import ListSettingsServiceOne from "../services/SettingServices/ListSettingsServiceOne";
import AutorDaRespostaNoPainelService from "../services/TicketServices/AutorDaRespostaNoPainelService";
import TravaDeEnvioNoTicketService from "../services/TicketServices/TravaDeEnvioNoTicketService";
import CheckContactNumber from "../services/WbotServices/CheckNumber";
import CheckIsValidContact from "../services/WbotServices/CheckIsValidContact";
import GetProfilePicUrl from "../services/WbotServices/GetProfilePicUrl";
import EnviarReacaoService from "../services/MessageServices/EnviarReacaoService";
import CreateOrUpdateContactService from "../services/ContactServices/CreateOrUpdateContactService";
import EnviarLocalizacaoService from "../services/MessageServices/EnviarLocalizacaoService";
import EncaminharMensagemService from "../services/MessageServices/EncaminharMensagemService";
import ConexaoDeRespostaService from "../services/MessageServices/ConexaoDeRespostaService";
import { lerOpcoes } from "../helpers/escolhaInterativa";
import { lerCartaoDeContato } from "../helpers/cartaoDeContato";
import SendContactCardService from "../services/MessageServices/SendContactCardService";
import { legendaDoAnexo } from "../helpers/legendaDoAnexo";
type IndexQuery = {
  pageNumber: string;
  ate?: string;
  offset?: string;
};

/**
 * As filas que o usuário pode ler. Admin lê todas (lista vazia = sem filtro).
 * A listagem e a busca da conversa usam a MESMA régua: a lupa não pode achar o
 * que a conversa não mostra.
 */
const filasDoUsuario = async (req: Request): Promise<number[]> => {
  const queues: number[] = [];

  // Admin e quem tem "Ver todas as conversas" leem tudo (lista vazia = sem
  // filtro), pela mesma régua da lista de atendimentos.
  if (!(await usuarioVeTodas(req.user))) {
    const user = await User.findByPk(req.user.id, {
      include: [{ model: Queue, as: "queues" }]
    });
    user.queues.forEach(queue => {
      queues.push(queue.id);
    });
  }

  return queues;
};

/** GET /messages/:ticketId/search?q= — a lupa do chat. Só leitura. */
export const buscar = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;

  const resposta = await SearchMessagesService({
    ticketId,
    companyId,
    q: req.query.q,
    queues: await filasDoUsuario(req)
  });

  return res.json(resposta);
};

type MessageData = {
  body: string;
  fromMe: boolean;
  read: boolean;
  quotedMsg?: Message;
  number?: string;
  closeTicket?: true;
  /** o atendimento de onde a resposta sai — vence o roteamento por número */
  ticketId?: number | string;
  /**
   * Sai pela conexão do TOKEN, sem o desvio para "onde o contato escreveu por
   * último". O agente manda quando separa a conversa por número (cliente com 2
   * lojas): ele sabe de qual loja é a mensagem, e o desvio a jogava no chat da
   * outra (Maxtec/Protec 15/11). Vem como string no multipart.
   */
  fixarConexao?: boolean | string;
  /**
   * Opções de resposta (o agente perguntando a unidade): no canal oficial a
   * mensagem sai com botões/lista; nos outros, texto como sempre. Array no
   * JSON ou string JSON no multipart. Ver helpers/escolhaInterativa.
   */
  botoes?: string[] | string;
  /**
   * Cartão de contato `{ nome, telefone }` (o agente passando o contato de uma
   * unidade). Oficial, uazapi e Baileys mandam o cartão; os outros canais, o
   * texto "Nome: +55…". O `body` é ignorado quando o cartão é válido (o agente
   * manda o texto nele para CRM antigo, que não conhece o campo). Objeto no
   * JSON ou string JSON no multipart. Ver helpers/cartaoDeContato.
   */
  contato?: { nome?: string; telefone?: string } | string;
};

export const index = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { pageNumber, ate, offset } = req.query as IndexQuery;
  const { companyId } = req.user;
  const queues = await filasDoUsuario(req);

  const { count, messages, ticket, hasMore } = await ListMessagesService({
    pageNumber,
    ticketId,
    companyId,
    queues,
    ate: ate ? String(ate) : undefined,
    offset: offset !== undefined ? Number(offset) : undefined
  });

  /*
   * ESPIAR nao marca como lida.
   *
   * O icone de olho da lista de atendimentos existe para ver uma conversa que
   * NAO e sua, sem tocar nela — e ate aqui abrir o espiar chamava o mesmo
   * `SetTicketMessagesAsRead` da conversa de verdade. Isso fazia tres coisas,
   * e nenhuma delas e o que espiar quer:
   *
   * 1. zerava o contador de nao lidas, sumindo com o badge do card;
   * 2. marcava `Messages.read`, que e o que alimenta o `chatModify`;
   * 3. mandava `markRead` ao WhatsApp DO CLIENTE pelo Baileys — ou seja,
   *    o cliente via "visualizado" porque alguem espiou.
   *
   * O terceiro e o pior: espiar mexia no aparelho de outra pessoa.
   *
   * A bandeira so REDUZ efeito colateral, entao nao ha o que validar: no pior
   * caso alguem manda `espiar=true` numa conversa que esta abrindo de verdade,
   * e o contador zera na proxima carga. Nunca o contrario.
   */
  // Super-admin visitando outra empresa também só espia: marcar como lida
  // zeraria o contador do atendente de verdade.
  const espiando =
    String(req.query.espiar) === "true" ||
    Boolean(req.user.somenteLeitura) ||
    // A visita com edição também só espia ao abrir: abrir a conversa não pode
    // zerar a não lida do atendente de verdade sem ninguém da loja ter lido.
    Boolean(req.user.visitaEdicao);

  // Com "só marcar como lida quando o vendedor responder", abrir a conversa
  // não zera o contador: quem zera é a resposta ou o botão Marcar como lida.
  if (!espiando && !(await lidaSoPeloVendedor(companyId))) {
    SetTicketMessagesAsRead(ticket);
  }

  return res.json({ count, messages, ticket, hasMore });
};

/**
 * Transcreve o áudio de uma mensagem, a pedido de quem está lendo a conversa.
 *
 * Quem enxerga o atendimento pode transcrevê-lo: a régua é a mesma de ouvir o
 * áudio, e o serviço confere a empresa na busca da mensagem. Uma trava a mais
 * impediria o atendente de ler a própria conversa.
 */
export const transcrever = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { messageId } = req.params;
  const { companyId } = req.user;

  const mensagem = await TranscreverAudioService({ messageId, companyId });

  return res.status(200).json({
    transcription: mensagem.transcription,
    transcriptionStatus: mensagem.transcriptionStatus
  });
};

/**
 * O recurso está ligado nesta instalação? A tela só desenha o botão se sim —
 * sem o serviço configurado, ele seria um clique que sempre falha.
 */
export const transcricaoConfig = async (
  req: Request,
  res: Response
): Promise<Response> => {
  return res.status(200).json({ disponivel: transcricaoDisponivel() });
};

export const store = async (req: Request, res: Response): Promise<Response> => {
  const { ticketId } = req.params;
  const { body, quotedMsg }: MessageData = req.body;
  const medias = req.files as Express.Multer.File[];
  const { companyId } = req.user;

  const ticket = await ShowTicketService(ticketId, companyId);

  // Atendimento de outra pessoa: nada sai (nem /encerrar). Antes de marcar
  // como lido, que também é ação de quem atende.
  await TravaDeEnvioNoTicketService(ticket, Number(req.user?.id), companyId, req.user?.profile);

  SetTicketMessagesAsRead(ticket);

  /*
   * `/encerrar` (ligado por empresa): devolve o atendimento para FixIA e o
   * contato ao agente de IA, e NÃO vai para o WhatsApp. Antes de tudo —
   * inclusive do "assumir ao responder", que pausaria o agente de novo. Ver
   * `ComandoEncerrarService`.
   */
  if (!temMidiaNoEnvio(medias)) {
    const comando = await ComandoEncerrarService(
      ticket,
      companyId,
      Number(req.user?.id) || null,
      body
    );
    if (comando.interceptado) {
      return res.status(200).json({
        comando: "encerrar",
        despachado: !!comando.despachado,
        motivo: comando.motivo || null
      });
    }
  }

  /*
   * Quem chegou até aqui passou pelo isAuth: é uma PESSOA escrevendo no
   * painel. Normalmente é quem está logado; na loja de um computador só, com
   * "Escolher o atendente ao aceitar" ligado, é o dono do atendimento — ver
   * `AutorDaRespostaNoPainelService`.
   */
  const autor = await AutorDaRespostaNoPainelService(
    ticket,
    Number(req.user?.id),
    companyId
  );

  if (temMidiaNoEnvio(medias)) {

    /*
     * Em SÉRIE, na ordem em que a pessoa escolheu (2026-09-24). Em paralelo,
     * várias fotos chegavam ao cliente embaralhadas — a primeira a terminar o
     * upload saía primeiro. E, falhando uma, as seguintes não saem e os
     * arquivos delas são limpos: o multer já os gravou em `public/`.
     */
    for (let index = 0; index < medias.length; index += 1) {
      const media = medias[index];
      /*
       * Comprime o vídeo que não caberia no envio e descarta a cópia quando
       * o mesmo arquivo já está no disco. Vem ANTES do sender: é o `path`
       * preparado aqui que vira o `mediaUrl` da mensagem.
       */
      await prepararMidiaParaEnvio(media);

      try {
        await SendWhatsAppMedia({
          media,
          ticket,
          body: Array.isArray(body) ? body[index] : body,
          autor
        });
      } catch (err: any) {
        /*
         * O multer já gravou o arquivo em `public/` antes de chegar aqui, e
         * a mensagem só nasce DEPOIS que a Meta aceita. Sem esta limpeza o
         * arquivo fica órfão para sempre — foram 24 GB assim até 2026-08-28,
         * quase tudo vídeo acima do limite de 16 MB, reenviado várias vezes.
         * Ver `helpers/apagarUploadNaoEnviado`.
         */
        const motivo = err?.message || String(err);
        await limparMidiaDoEnvioFalho(media, motivo);
        for (const resto of medias.slice(index + 1)) {
          await limparMidiaDoEnvioFalho(resto, motivo);
        }
        throw err;
      }
    }
  } else {
    const send = await SendWhatsAppMessage({
      body,
      ticket,
      quotedMsg,
      autor
    });
  }

  // Quem responde ASSUME: o ticket sai da aba FixIA e vai para Equipe, com o
  // agente de IA pausado. Depois do envio de propósito — resposta recusada
  // pela Meta não muda o ticket de aba. Desligado por padrão, por empresa.
  await AssumirTicketAoResponderService(
    ticket,
    Number(req.user?.id),
    companyId
  );

  return res.send();
};

export const remove = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { messageId } = req.params;
  const { companyId } = req.user;

  // uazapi apaga de verdade (para todos); o resto segue o caminho antigo, que
  // só funciona no Baileys.
  const daUazapi = await ehMensagemDaUazapi(messageId, companyId);
  const message = daUazapi
    ? await apagarMensagemUazapi(messageId, companyId)
    : await DeleteWhatsAppMessage(messageId, companyId);

  const io = getIO();
  io.to(message.ticketId.toString()).emit(`company-${companyId}-appMessage`, {
    action: "update",
    message
  });

  return res.send();
};

/** PUT /messages/:messageId { body } — editar mensagem enviada (só uazapi). */
export const editar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { messageId } = req.params;
  const { companyId } = req.user;
  const { body } = req.body || {};

  const message = await editarMensagemUazapi(messageId, companyId, body);

  const io = getIO();
  io.to(message.ticketId.toString()).emit(`company-${companyId}-appMessage`, {
    action: "update",
    message
  });

  return res.json(message);
};

/** A mensagem é de um atendimento cuja conexão é uazapi? */
const ehMensagemDaUazapi = async (
  messageId: string,
  companyId: number
): Promise<boolean> => {
  const m = await Message.findOne({
    where: { id: messageId, companyId },
    attributes: ["id", "ticketId"],
    include: [
      {
        model: Ticket,
        as: "ticket",
        attributes: ["id", "whatsappId"],
        include: [{ model: Whatsapp, as: "whatsapp", attributes: ["channel"] }]
      }
    ]
  });
  return (m as any)?.ticket?.whatsapp?.channel === "uazapi";
};

export const send = async (req: Request, res: Response): Promise<Response> => {
  const { whatsappId } = req.params as unknown as { whatsappId: number };
  const messageData: MessageData = req.body;
  const medias = req.files as Express.Multer.File[];

  try {
    const whatsapp = await Whatsapp.findByPk(whatsappId);

    if (!whatsapp) {
      throw new Error("Não foi possível realizar a operação");
    }

    const ticketPedido = messageData.ticketId;

    if (messageData.number === undefined && !ticketPedido) {
      throw new Error("O número é obrigatório");
    }

    const numberToTest = messageData.number;
    const companyId = whatsapp.companyId;

    // Configurações › Opções › "Assinar as mensagens do agente": o texto sai
    // como `*Nome do agente:*` + mensagem, como a assinatura do painel.
    const [assinar, nomeAgente] = await Promise.all([
      ListSettingsServiceOne({ companyId, key: CHAVE_ASSINAR_AGENTE }),
      ListSettingsServiceOne({ companyId, key: CHAVE_NOME_DO_AGENTE })
    ]);
    const body = assinarTextoDoAgente(
      messageData.body,
      assinar?.value === "enabled",
      nomeAgente?.value
    ) as string;

    /*
     * O token identifica a EMPRESA e uma conexão — mas a conversa pode estar
     * em outra: o segundo número da loja, ou o Instagram. Responder pela do
     * token sai por um número com o qual o cliente nunca falou (131047 no
     * WhatsApp, 131026 no Instagram) e ainda deixa um ticket fantasma "fora
     * da janela" na conexão errada.
     *
     * Dois caminhos, do mais certo para o mais adivinhado:
     *
     * 1. `ticketId` no corpo — o webhook que avisa o agente já leva o id do
     *    atendimento; quem o devolve está DIZENDO de qual conversa responde,
     *    e a resposta sai por aquele atendimento, sem adivinhar nada. O token
     *    só autentica: o ticket tem de ser da mesma empresa.
     * 2. só `number` — a conexão é a do atendimento em que o contato mandou a
     *    última mensagem RECEBIDA (ConexaoDeRespostaService); contato que
     *    nunca escreveu fica na conexão do token, como sempre foi.
     */
    let ticket: Ticket;
    let contact: Contact;
    let conexao: { id: number; channel: string };

    if (ticketPedido) {
      // Lança para ticket de outra empresa ou inexistente.
      ticket = await ShowTicketService(ticketPedido, companyId);
      if (!ticket.whatsapp) {
        throw new AppError(
          `O atendimento ${ticket.id} está sem conexão — não há por onde responder.`,
          400
        );
      }
      contact = ticket.contact;
      conexao = ticket.whatsapp;
    } else {
      const regua = await ConexaoDeRespostaService({
        number: String(numberToTest).replace(/\D/g, ""),
        companyId,
        conexaoDoToken: whatsapp
      });
      // 3. `fixarConexao` — quem chama sabe o NÚMERO (o agente com uma conversa
      //    por número): o desvio de um número para OUTRO número do mesmo canal é
      //    ignorado. Troca de canal (contato de Instagram) continua valendo:
      //    pelo canal do token o envio nem chegaria.
      const fixar = ["true", "1"].includes(String(messageData.fixarConexao ?? "").toLowerCase());
      const rota =
        fixar && regua.whatsapp.id !== whatsapp.id && regua.whatsapp.channel === whatsapp.channel
          ? { whatsapp, contact: null }
          : regua;
      conexao = rota.whatsapp;

      if (rota.contact) {
        contact = rota.contact;
      } else {
        // Caminho de sempre. O CheckContactNumber e o CreateOrUpdate ficam
        // FORA do desvio de propósito: no contato de Instagram eles
        // sobrescreveriam a foto de perfil com o nopicture.png do canal oficial.
        const CheckValidNumber = await CheckContactNumber(numberToTest, companyId);
        const number = CheckValidNumber.jid.replace(/\D/g, "");
        const profilePicUrl = await GetProfilePicUrl(number, companyId);
        contact = await CreateOrUpdateContactService({
          name: `${number}`,
          number,
          profilePicUrl,
          isGroup: false,
          companyId
        });
      }

      // MANTER_NAO_LIDAS: quem entra por aqui é o agente de IA (ou o n8n) —
      // resposta de robô não marca a conversa como lida. Passava `0`, que
      // zerava o contador a cada resposta da IA sem `ticketId`.
      ticket = await FindOrCreateTicketService(contact, conexao.id!, MANTER_NAO_LIDAS, companyId);
    }

    // Conexão do token ≠ conexão usada é o sinal de token colado errado (ou
    // de um só token para dois números). Não é erro — a resposta sai certa —,
    // mas é WARN, para aparecer no log sem precisar de um ticket fantasma
    // para alguém notar.
    if (conexao.id !== whatsapp.id) {
      logger.warn(
        `[api/messages/send] token da conexão ${whatsapp.id}, resposta pela ${conexao.id} (${conexao.channel}) — ${
          ticketPedido ? `ticketId ${ticket.id} informado` : `contato ${contact.number} escreveu por último lá`
        } (empresa ${companyId})`
      );
    }

    if (temMidiaNoEnvio(medias)) {
      await Promise.all(
        medias.map(async (media: Express.Multer.File, indice: number) => {
          // Mesma preparação do painel — inclusive no ramo Baileys abaixo, que
          // entrega o caminho para a fila: o arquivo já vai preparado.
          await prepararMidiaParaEnvio(media);

          // O `body` é a legenda do envio, não de cada arquivo: só o 1º anexo leva.
          const legenda = legendaDoAnexo(indice, body);

          // Canais sem sessão Baileys (official/hub/iasolution): a fila usa um
          // helper Baileys-only (helpers/SendMessage), então enviamos direto
          // pelo sender que trata o canal correto.
          if (conexao.channel !== "baileys") {
            try {
              await SendWhatsAppMedia({ media, ticket, body: legenda, autor: AUTOR_IA });
            } catch (err: any) {
              // Mesma limpeza do painel. Aqui ela pesa ainda mais: quem chama
              // é uma automação, que reenvia sozinha — e cada tentativa
              // deixava mais um arquivo para trás.
              await limparMidiaDoEnvioFalho(media, err?.message || String(err));
              throw err;
            }
            return;
          }

          /*
           * O ramo Baileys entrega o CAMINHO para a fila e sai. O arquivo
           * ainda vai ser lido depois, por outro processo: apagá-lo aqui
           * mataria o envio que acabou de ser agendado.
           */
          await req.app.get("queues").messageQueue.add(
            "SendMessage",
            {
              whatsappId: conexao.id,
              data: {
                number: contact.number,
                body: legenda
                  ? formatBody(legenda, contact)
                  : indice === 0
                    ? media.originalname
                    : "",
                mediaPath: media.path,
                fileName: media.originalname
              }
            },
            { removeOnComplete: true, attempts: 3 }
          );
        })
      );
    } else if (lerCartaoDeContato(messageData.contato)) {
      await SendContactCardService({
        cartao: lerCartaoDeContato(messageData.contato)!,
        ticket,
        autor: AUTOR_IA
      });
    } else {
      // Esta rota é autenticada pelo TOKEN DA CONEXÃO, não por sessão de
      // usuário: quem entra por aqui é o agente de IA. É o que separa, na
      // conversa, a resposta automática da resposta de uma pessoa.
      await SendWhatsAppMessage({
        body: formatBody(body, contact),
        ticket,
        autor: AUTOR_IA,
        opcoes: lerOpcoes(messageData.botoes)
      });

      await ticket.update({
        lastMessage: body,
      });

    }

    if (messageData.closeTicket) {
      // Quem chama a API externa (o agente de IA, hoje) pode pedir o
      // fechamento junto com a mensagem. Sem este log não havia como saber que
      // um ticket foi fechado por aqui: o atendente via a conversa voltar para
      // Aguardando/Suporte na próxima mensagem do cliente e parecia que o
      // aceite nunca tinha acontecido.
      logger.info(
        `API externa pediu closeTicket no ticket ${ticket.id} (empresa ${companyId})`
      );
      setTimeout(async () => {
        await UpdateTicketService({
          ticketId: ticket.id,
          ticketData: { status: "closed" },
          companyId,
          // Quem entra por esta rota é o agente de IA — é a mesma origem que o
          // selo de autoria da mensagem já chama de "ai".
          actionOrigin: "ai"
        });
      }, 1000);
    }

    // NÃO marcamos as mensagens como lidas aqui. Quem entra por esta rota é o
    // agente de IA respondendo — a conversa deve continuar "não respondida" no
    // celular do cliente (Coexistência), com o badge de contagem. No canal
    // oficial isso já é inofensivo (não há sessão Baileys, o read receipt nunca
    // sai), mas numa conexão Baileys o SetTicketMessagesAsRead dispararia o
    // markRead e zeraria o contador do aparelho. Ver comentário em
    // HandleOfficialWebhook.ts e a remoção de markOfficialMessageRead.

    // Os ids voltam para quem chamou saber POR ONDE saiu — é o que permite ao
    // agente logar a conexão e ao n8n reaproveitar o ticketId na próxima.
    return res.send({
      mensagem: "Mensagem enviada",
      ticketId: ticket.id,
      whatsappId: conexao.id
    });
  } catch (err: any) {
    if (Object.keys(err).length === 0) {
      throw new AppError(
        "Não foi possível enviar a mensagem, tente novamente em alguns instantes"
      );
    } else {
      throw new AppError(err.message);
    }
  }
};

export const sendMessageFlow = async (
  whatsappId: number,
  body: any,
  req: Request,
  files?: Express.Multer.File[]
): Promise<String> => {
  const messageData = body;
  const medias = files;

  try {
    const whatsapp = await Whatsapp.findByPk(whatsappId);

    if (!whatsapp) {
      throw new Error("Não foi possível realizar a operação");
    }

    if (messageData.number === undefined) {
      throw new Error("O número é obrigatório");
    }

    const numberToTest = messageData.number;
    const body = messageData.body;

    const companyId = messageData.companyId;

    const CheckValidNumber = await CheckContactNumber(numberToTest, companyId);
    const number = numberToTest.replace(/\D/g, "");

    if (temMidiaNoEnvio(medias)) {
      await Promise.all(
        medias.map(async (media: Express.Multer.File) => {
          await req.app.get("queues").messageQueue.add(
            "SendMessage",
            {
              whatsappId,
              data: {
                number,
                body: media.originalname,
                mediaPath: media.path
              }
            },
            { removeOnComplete: true, attempts: 3 }
          );
        })
      );
    } else {
      req.app.get("queues").messageQueue.add(
        "SendMessage",
        {
          whatsappId,
          data: {
            number,
            body
          }
        },

        { removeOnComplete: false, attempts: 3 }
      );
    }

    return "Mensagem enviada";
  } catch (err: any) {
    if (Object.keys(err).length === 0) {
      throw new AppError(
        "Não foi possível enviar a mensagem, tente novamente em alguns instantes"
      );
    } else {
      throw new AppError(err.message);
    }
  }
};

/**
 * Reagir a uma mensagem pelo painel.
 *
 * Qualquer atendente da empresa: quem está na conversa é quem reage, e reagir
 * é uma resposta como outra qualquer. A empresa vem da SESSÃO, nunca do corpo.
 *
 * Emoji vazio REMOVE a reação — a mesma modelagem que a Meta usa, e a mesma
 * que chega pelo webhook. Um segundo verbo aqui ("desreagir") inventaria uma
 * distinção que o WhatsApp não faz.
 */
export const reagir = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { messageId } = req.params;
  const { companyId } = req.user;
  const { emoji } = req.body || {};

  await EnviarReacaoService({ messageId, companyId, emoji });

  return res.status(200).json({ ok: true });
};


/**
 * Envia uma localização pelo painel.
 *
 * O `userId` sai do TOKEN, nunca do corpo: ele vira a autoria da mensagem, e
 * aceitá-lo de fora deixaria qualquer atendente assinar em nome de outro.
 */
export const enviarLocalizacao = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { ticketId } = req.params;
  const { companyId, id: userId } = req.user;
  const { localizacao, nome, endereco } = req.body || {};

  await TravaDeEnvioNoTicketService(
    await ShowTicketService(ticketId, companyId),
    Number(userId),
    companyId,
    req.user?.profile
  );

  const mensagem = await EnviarLocalizacaoService({
    ticketId: Number(ticketId),
    companyId,
    userId: Number(userId),
    localizacao,
    nome,
    endereco
  });

  return res.status(200).json({ ok: true, id: mensagem?.id });
};
/**
 * POST /messages/:messageId/forward { contactIds } — reenvia a mensagem para
 * os contatos escolhidos e diz o que aconteceu com cada um.
 */
export const encaminhar = async (
  req: Request,
  res: Response
): Promise<Response> => {
  const { messageId } = req.params;
  const { companyId, id: userId } = req.user;

  const resultados = await EncaminharMensagemService({
    messageId,
    contactIds: (req.body || {}).contactIds,
    companyId,
    userId: Number(userId)
  });

  return res.status(200).json({ resultados });
};

/**
 * GET /messages/:ticketId/media-zip?ids=1,2,3 — baixa várias fotos e vídeos
 * da conversa num .zip só. O arquivo vai direto na resposta; nada é gravado
 * em `public/`. Os cabeçalhos só saem depois de o serviço validar tudo, senão
 * um erro chegaria ao navegador como zip quebrado.
 */
export const baixarMidias = async (
  req: Request,
  res: Response
): Promise<void> => {
  const { ticketId } = req.params;
  const { companyId } = req.user;
  const ids = String((req.query as any).ids || "").split(",");

  const resultado = await MidiasDaConversaService({ ticketId, companyId, ids });

  res.setHeader("Content-Type", "application/zip");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${resultado.nomeDoArquivo}"`
  );
  res.setHeader("X-Arquivos-Incluidos", String(resultado.incluidos));
  res.setHeader("X-Arquivos-Faltando", String(resultado.faltando));
  res.setHeader(
    "Access-Control-Expose-Headers",
    "Content-Disposition, X-Arquivos-Incluidos, X-Arquivos-Faltando"
  );
  res.send(resultado.zip);
};
