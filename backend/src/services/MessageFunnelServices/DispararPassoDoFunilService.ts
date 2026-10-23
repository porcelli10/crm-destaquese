import path from "path";
import { Op } from "sequelize";

import Message from "../../models/Message";
import MediaAsset from "../../models/MediaAsset";
import MessageFunnel from "../../models/MessageFunnel";
import MessageFunnelRun from "../../models/MessageFunnelRun";
import MessageFunnelStep from "../../models/MessageFunnelStep";
import TicketTag from "../../models/TicketTag";
import Company from "../../models/Company";
import funilQueue from "../../libs/funilQueue";
import { liberadoParaEnviarEm } from "../../helpers/horarioDeExpediente";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import SendSmsService from "../SmsServices/SendSmsService";
import SendEmailService from "../EmailServices/SendEmailService";
import EnviarTemplatePeloCanal from "../TemplateServices/EnviarTemplatePeloCanal";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { caminhoNaPastaPublica } from "../../helpers/apagarUploadNaoEnviado";
import {
  canalTemJanela,
  entradaQueAbreJanela,
  janelaAberta
} from "../../helpers/janelaDeConversa";
import { ehTelefoneBrasileiro } from "../../helpers/numeroBrasileiro";
import formatBody from "../../helpers/Mustache";
import {
  MOTIVO_DE_PARADA,
  passoAtravessaJanelaFechada
} from "../../helpers/statusDoFunil";
import { logger } from "../../utils/logger";
import { PassoNaFila } from "./AgendarFunilService";

/**
 * Para a execução inteira, com o motivo escrito.
 *
 * É por aqui que a decisão "janela fechada encerra a sequência" se cumpre sem
 * mexer na fila: os passos seguintes continuam agendados, leem esta linha e
 * desistem sozinhos. Cancelar job do Bull seria frágil (id, retentativa, fila
 * reiniciada) e deixaria o estado só no Redis, que é onde ele não deve morar.
 */
const pararExecucao = async (
  execucao: MessageFunnelRun,
  motivo: string,
  posicao?: number | null
): Promise<void> => {
  await execucao.update({
    status: "parado",
    stoppedReason: motivo,
    stoppedAtPosition: posicao ?? null,
    finishedAt: new Date()
  });

  logger.info(
    `[funil] execução ${execucao.id} ("${execucao.funnelName}") parada: ${motivo}`
  );
};

/**
 * Monta o objeto que os senders esperam a partir de um arquivo GUARDADO.
 *
 * `SendWhatsAppMedia` pede um `Express.Multer.File`, mas só consome `path`,
 * `mimetype` e `originalname` — é a mesma passagem que o PDF da O.S. já usa. O
 * `originalname` é o NOME DE EXIBIÇÃO do cadastro mais a extensão real: ele
 * vira o rótulo do documento no WhatsApp, e mandar o nome em hash
 * (`a3f9…c1.pdf`) faria o cliente receber um arquivo sem nome.
 */
const arquivoDaBiblioteca = (asset: MediaAsset): any => {
  const nomeNoDisco = asset.getDataValue("fileName");
  const extensao = path.extname(nomeNoDisco || "");

  return {
    path: caminhoNaPastaPublica(nomeNoDisco),
    mimetype: asset.mimetype,
    originalname: `${asset.name}${extensao}`,
    size: asset.size
  };
};

/**
 * Dispara UM passo do funil.
 *
 * NUNCA lança: quem chama é o processador da fila, e um passo que estoura não
 * pode derrubar os das outras pessoas.
 */
const DispararPassoDoFunilService = async (
  job: PassoNaFila
): Promise<void> => {
  try {
    const execucao = await MessageFunnelRun.findByPk(job.runId);

    if (!execucao) {
      logger.warn(`[funil] execução ${job.runId} não existe mais`);
      return;
    }

    /*
     * A execução já parou (ou terminou): este passo e todos os seguintes
     * morrem aqui. É o mecanismo inteiro de "parar o funil no meio".
     */
    if (execucao.status !== "andando") {
      logger.info(
        `[funil] passo do job ${job.stepId} ignorado: execução ${execucao.id} está "${execucao.status}"`
      );
      return;
    }

    const passo = await MessageFunnelStep.findByPk(job.stepId, {
      include: [{ model: MediaAsset, as: "media" }]
    });

    /*
     * Passo apagado ou desligado DEPOIS de agendado não para a sequência: quem
     * editou o funil no meio do caminho quis mudar o futuro, não cancelar o que
     * já estava rodando. O passo é pulado e os seguintes continuam.
     */
    if (!passo || !passo.active) {
      logger.info(
        `[funil] passo ${job.stepId} da execução ${execucao.id} não existe mais ou foi desligado — pulado`
      );
      await concluirSeFoiOUltimo(execucao, passo?.position ?? null);
      return;
    }

    const ticket = await ShowTicketService(job.ticketId, job.companyId);

    if (!ticket) {
      await pararExecucao(execucao, MOTIVO_DE_PARADA.semTicket, passo.position);
      return;
    }

    /*
     * ## Guarda 1 — o card saiu da coluna
     *
     * O funil é DAQUELA coluna: o card ter saído quer dizer que o estado que o
     * justificava mudou. É também o botão de cancelar que a pessoa já tem sem
     * precisar de tela nova — arrastar o card para.
     */
    if (execucao.tagId) {
      const aindaNaColuna = await TicketTag.findOne({
        where: { ticketId: execucao.ticketId, tagId: execucao.tagId }
      });

      if (!aindaNaColuna) {
        await pararExecucao(
          execucao,
          MOTIVO_DE_PARADA.saiuDaColuna,
          passo.position
        );
        return;
      }
    }

    const funil = execucao.funnelId
      ? await MessageFunnel.findByPk(execucao.funnelId)
      : null;

    /*
     * ## Guarda 2 — o cliente respondeu
     *
     * `fromMe: false` é o cliente falando. Seguir cutucando quem acabou de
     * responder é o defeito que esta guarda existe para evitar, e ele não
     * aparece em log nenhum: aparece na conversa. Há um caso real no
     * repositório do agente (Claudio/iC Store, 31/07) em que o follow-up
     * cutucou o cliente três vezes por cima do atendente.
     *
     * Funil apagado no meio do caminho vale como "para se responder": é o
     * padrão, e na dúvida o lado seguro é o que fala menos.
     */
    if (!funil || funil.stopOnReply) {
      const resposta = await Message.findOne({
        where: {
          ticketId: execucao.ticketId,
          fromMe: false,
          createdAt: { [Op.gt]: execucao.startedAt }
        }
      });

      if (resposta) {
        await pararExecucao(
          execucao,
          MOTIVO_DE_PARADA.respondeu,
          passo.position
        );
        return;
      }
    }

    /*
     * ## Guarda 3 — a janela de 24h da Meta
     *
     * Decisão do Fabio em 2026-09-02: janela fechada **encerra a sequência**,
     * não pula o passo. Mandar o passo 4 para quem nunca recebeu o 2 é pior do
     * que não mandar nada.
     *
     * Medido antes de escrever, nas 2.304 movimentações de coluna dos 30 dias
     * anteriores: **94,4% acontecem com a janela ABERTA**, e a mediana de janela
     * restante é de 24,0 h — o card é movido praticamente no instante em que o
     * cliente escreveu. Ou seja, isto não é o caso comum: é a exceção, e é por
     * isso que ela pode ser cara sem prejudicar o uso normal.
     *
     * Quem configurou um TEMPLATE no passo escapou da guarda de propósito —
     * template aprovado atravessa a janela, e escolher um é dizer "este passo
     * sai de qualquer jeito".
     */
    if (
      canalTemJanela(ticket.whatsapp?.channel) &&
      !passoAtravessaJanelaFechada(passo)
    ) {
      const ultimaEntrada = await Message.findOne({
        where: { ticketId: execucao.ticketId, fromMe: false },
        order: [["createdAt", "DESC"]],
        attributes: ["createdAt"]
      });

      if (
        !janelaAberta(
          entradaQueAbreJanela(
            ultimaEntrada?.createdAt,
            (ticket as any).whatsapp?.createdAt
          )
        )
      ) {
        await pararExecucao(
          execucao,
          MOTIVO_DE_PARADA.janelaFechada,
          passo.position
        );
        return;
      }
    }

    if (await adiouParaForaDoSilencio(job)) return;

    await enviarPasso(passo, ticket, execucao);

    await concluirSeFoiOUltimo(execucao, passo.position);
  } catch (err: any) {
    logger.error(
      `[funil] erro no passo ${job?.stepId} da execução ${job?.runId}: ${err.message}`
    );
  }
};

/**
 * ## Guarda 4 — fora de hora, espera
 *
 * Passo que cai fora do expediente da empresa (ou, sem expediente, na janela de
 * silêncio 21h–8h) volta para a fila e sai na abertura seguinte. O MESMO job é
 * reenfileirado: quando ele rodar de novo, as guardas acima valem outra vez — o
 * cliente que respondeu de manhã ou o card que saiu da coluna ainda param a
 * sequência. Devolve `true` quando adiou.
 *
 * Nunca lança: falha ao ler o horário ou ao reenfileirar vira "manda agora",
 * que é o comportamento de antes.
 */
const adiouParaForaDoSilencio = async (job: PassoNaFila): Promise<boolean> => {
  try {
    const empresa = await Company.findByPk(job.companyId, {
      attributes: ["id", "schedules"]
    });
    const agora = Date.now();
    const quando = liberadoParaEnviarEm(empresa?.schedules ?? [], agora);
    if (quando <= agora) return false;

    await funilQueue.add("PassoDoFunil", job, {
      delay: quando - agora,
      removeOnComplete: true
    });
    logger.info(
      `[funil] passo ${job.stepId} da execução ${job.runId} adiado para ${new Date(
        quando
      ).toISOString()} (fora do horário)`
    );
    return true;
  } catch (err: any) {
    logger.warn(
      `[funil] não deu para conferir o horário do passo ${job.stepId}: ${err?.message}; enviando agora`
    );
    return false;
  }
};

/**
 * Marca a execução como concluída quando não há passo ATIVO depois deste.
 *
 * Lido do banco a cada passo, e não guardado no job: assim um passo
 * acrescentado ao funil enquanto a execução anda não deixa a linha presa em
 * "andando" para sempre, e um passo removido não impede o encerramento.
 */
const concluirSeFoiOUltimo = async (
  execucao: MessageFunnelRun,
  posicao: number | null
): Promise<void> => {
  if (posicao === null || !execucao.funnelId) return;

  const faltam = await MessageFunnelStep.count({
    where: {
      funnelId: execucao.funnelId,
      active: true,
      position: { [Op.gt]: posicao }
    }
  });

  if (faltam) return;

  await execucao.update({ status: "concluido", finishedAt: new Date() });

  logger.info(
    `[funil] execução ${execucao.id} ("${execucao.funnelName}") concluída`
  );
};

/** O envio propriamente dito, por canal. */
const enviarPasso = async (
  passo: MessageFunnelStep,
  ticket: any,
  execucao: MessageFunnelRun
): Promise<void> => {
  const contato = ticket.contact;
  const origem = `funil:${execucao.funnelName || execucao.funnelId}`;
  const texto = formatBody(passo.body || "", contato);

  if (passo.channel === "sms") {
    const numero = contato?.number || "";

    /*
     * `Contact.number` nem sempre é telefone: no Instagram Direct ele guarda o
     * IGSID, de 17 dígitos. A validação do `SendSmsService` só exige 10, então
     * o IGSID passaria e o provedor cobraria a tentativa.
     */
    if (!ehTelefoneBrasileiro(numero)) {
      logger.warn(
        `[funil] SMS não enviado: ${numero} não tem cara de telefone brasileiro (ticket ${ticket.id})`
      );
      return;
    }

    const r = await SendSmsService({
      companyId: execucao.companyId,
      numero,
      texto,
      origem
    });

    logger.info(
      `[funil] SMS do passo ${passo.position} no ticket ${ticket.id}: ${
        r.ok ? "enviado" : `NÃO enviado — ${r.motivo}`
      }`
    );
    return;
  }

  if (passo.channel === "email") {
    const email = contato?.email;

    if (!email) {
      logger.warn(`[funil] ticket ${ticket.id} sem e-mail`);
      return;
    }

    const r = await SendEmailService({
      companyId: execucao.companyId,
      para: email,
      assunto: formatBody(passo.subject || "", contato),
      texto,
      origem
    });

    logger.info(
      `[funil] e-mail do passo ${passo.position} no ticket ${ticket.id}: ${
        r.ok ? "enviado" : `NÃO enviado — ${r.motivo}`
      }`
    );
    return;
  }

  /*
   * WhatsApp. O template vence tudo quando existe — quem o escolheu escolheu a
   * garantia de sair mesmo fora da janela.
   *
   * A mídia NÃO viaja no template: um template só carrega imagem se tiver
   * header de mídia aprovado na WABA daquele cliente, e a Meta não aceita áudio
   * em template de forma nenhuma. Por isso o passo com template ignora o anexo,
   * e o log diz que ignorou — em vez de a mídia sumir calada.
   */
  if (passo.templateName) {
    if (passo.mediaId) {
      logger.warn(
        `[funil] passo ${passo.position} tem template E anexo; o anexo não vai (a Meta só o carrega em template com header de mídia aprovado)`
      );
    }

    await EnviarTemplatePeloCanal({
      ticket,
      templateName: passo.templateName,
      languageCode: passo.templateLanguage || "pt_BR",
      autor: AUTOR_SISTEMA
    });

    logger.info(
      `[funil] template ${passo.templateName} enviado no ticket ${ticket.id}`
    );
    return;
  }

  if (passo.media) {
    await SendWhatsAppMedia({
      media: arquivoDaBiblioteca(passo.media),
      ticket,
      body: texto,
      autor: AUTOR_SISTEMA,
      /*
       * Áudio de funil chega como NOTA DE VOZ, não como arquivo anexado — é o
       * que faz a mensagem soar como alguém falando. O arquivo já está em
       * Ogg/Opus desde o cadastro, então o sender marca `voice` e não converte
       * nem apaga nada. Ver `CreateMediaAssetService`.
       */
      comoNotaDeVoz: passo.media.mediaType === "audio"
    });

    logger.info(
      `[funil] passo ${passo.position} (${passo.media.mediaType} "${passo.media.name}") enviado no ticket ${ticket.id}`
    );
    return;
  }

  if (texto) {
    await SendWhatsAppMessage({ body: texto, ticket, autor: AUTOR_SISTEMA });

    logger.info(
      `[funil] passo ${passo.position} enviado no ticket ${ticket.id}`
    );
    return;
  }

  logger.warn(
    `[funil] passo ${passo.position} não tem texto, anexo nem template — nada a enviar`
  );
};

export default DispararPassoDoFunilService;
