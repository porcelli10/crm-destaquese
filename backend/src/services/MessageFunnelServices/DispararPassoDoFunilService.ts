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
import { atrasoEmMs } from "../../helpers/canaisDaCampanha";
import ShowTicketService from "../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "../WbotServices/SendWhatsAppMedia";
import SendSmsService from "../SmsServices/SendSmsService";
import SendEmailService from "../EmailServices/SendEmailService";
import EnviarTemplatePeloCanal, {
  CANAIS_COM_TEMPLATE
} from "../TemplateServices/EnviarTemplatePeloCanal";
import variaveisDoTemplateParaOTicket from "../TemplateServices/VariaveisDoTemplateParaOTicketService";
import { templateAprovadoNaConexao } from "../TemplateServices/BuscarCorpoDoTemplateService";
import Whatsapp from "../../models/Whatsapp";
import { AUTOR_SISTEMA } from "../../helpers/autorDaMensagem";
import { caminhoNaPastaPublica } from "../../helpers/apagarUploadNaoEnviado";
import {
  canalTemJanela,
  entradaQueAbreJanela,
  janelaAberta
} from "../../helpers/janelaDeConversa";
import { ehTelefoneBrasileiro } from "../../helpers/numeroBrasileiro";
import { clienteDecidiu } from "../../helpers/decisaoDoCliente";
import { respostaNeutra } from "../../helpers/respostaNeutra";
import formatBody from "../../helpers/Mustache";
import {
  MOTIVO_DE_PARADA,
  passoAtravessaJanelaFechada
} from "../../helpers/statusDoFunil";
import { logger } from "../../utils/logger";
import { PassoNaFila } from "./AgendarFunilService";
import DispararAutomacaoDeFunilConcluidoService from "./DispararAutomacaoDeFunilConcluidoService";
import { CANAL_LIGACAO } from "../../helpers/canalDeLigacao";

/**
 * Para a execução inteira, com o motivo escrito.
 *
 * É por aqui que a decisão "janela fechada encerra a sequência" se cumpre sem
 * mexer na fila: os passos seguintes continuam agendados, leem esta linha e
 * desistem sozinhos. Cancelar job do Bull seria frágil (id, retentativa, fila
 * reiniciada) e deixaria o estado só no Redis, que é onde ele não deve morar.
 */
export const pararExecucao = async (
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
     *
     * ### A resposta PAUSA a sequência; só mata quando o cliente está esperando
     *
     * Até 28/10 qualquer mensagem do cliente depois do início matava o funil —
     * mesmo quando a loja (ou o agente de IA) respondeu em seguida e o cliente
     * sumiu DE NOVO. Medido nos 7 dias antes da mudança: 834 execuções pararam
     * por "o cliente respondeu"; em 626 delas a ÚLTIMA mensagem do atendimento
     * era da loja e nenhum funil novo entrou — 27 empresas, 496 atendimentos
     * ainda abertos. O caso que abriu o chamado (iBtech, 27/10): o preço saiu às
     * 17:24, o cliente respondeu às 17:25, o agente respondeu às 17:26, e o
     * cliente nunca mais falou. Ninguém cutucou: o agente cala a cutucada dele
     * enquanto há orçamento em aberto (é o funil que deve retomar), e o funil
     * tinha morrido às 18:24 com "o cliente respondeu".
     *
     * Regra agora: o cliente falou por último → ele está esperando a loja, e
     * cutucar por cima é o defeito original — para. A LOJA falou por último →
     * o cliente silenciou de novo, e o silêncio passa a contar da última fala
     * da loja: se já passou o atraso do passo, o passo sai; senão o MESMO job
     * volta pra fila pelo que falta. Cada passo recontado assim mantém a
     * cadência inteira (1h → 1d → 2d) presa à última fala da loja, e a mensagem
     * do próprio funil conta como fala da loja. Quem sai da cadência de
     * verdade continua saindo pela coluna (Guarda 1): recusa, fechamento e
     * perdido movem o card.
     *
     * ### Antes de recontar: o cliente já decidiu? o atendimento fechou?
     *
     * Na prática ninguém tira o card da coluna quando o cliente aprova, e o
     * recontar acima cutucava quem tinha dito "pode fazer" — a loja responde
     * "pode sim, em até 3x" e vira a última a falar (Christian - Cellphone
     * Shop, 28/10: aprovado, consertado, retirado, e três cobranças). Duas
     * saídas, nenhuma pior que a regra de antes de 28/10 (qualquer resposta
     * matava):
     *  - o cliente aceitou ou recusou depois do início (`clienteDecidiu`);
     *  - o atendimento está FECHADO e o cliente respondeu depois do início — a
     *    loja encerrou uma conversa que andou. Quem fecha logo depois de orçar,
     *    sem resposta nenhuma, não cai aqui: a recuperação segue valendo.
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
        const falasDoCliente = await Message.findAll({
          where: {
            ticketId: execucao.ticketId,
            fromMe: false,
            isDeleted: false,
            createdAt: { [Op.gt]: execucao.startedAt }
          },
          order: [["createdAt", "ASC"]],
          attributes: ["body"],
          limit: 50
        });

        if (falasDoCliente.some(m => clienteDecidiu(m.body))) {
          await pararExecucao(
            execucao,
            MOTIVO_DE_PARADA.decidiu,
            passo.position
          );
          return;
        }

        if (ticket.status === "closed") {
          await pararExecucao(
            execucao,
            MOTIVO_DE_PARADA.fechouDepoisDaResposta,
            passo.position
          );
          return;
        }

        const ultima = await Message.findOne({
          where: { ticketId: execucao.ticketId, isDeleted: false },
          order: [["createdAt", "DESC"]],
          attributes: ["fromMe", "createdAt"]
        });

        /*
         * ### "Ok, obrigada" não é o cliente esperando a loja (18/11)
         *
         * Se TUDO o que o cliente disse depois da última fala da loja é recibo
         * ("Ok", "Obrigada!", "Entendi", "vou ver e te aviso" — `respostaNeutra`),
         * ninguém deve resposta a ninguém: vale como silêncio, contado a partir
         * desse recibo. LordFix 18/11: 4 orçamentos da equipe morreram no passo 0
         * com "o cliente respondeu" depois de um "Entendi" ou "Ok! Obrigada.".
         */
        let soRecibo = false;
        if (!ultima?.fromMe) {
          const recentes = await Message.findAll({
            where: {
              ticketId: execucao.ticketId,
              isDeleted: false,
              createdAt: { [Op.gt]: execucao.startedAt }
            },
            order: [["createdAt", "DESC"]],
            attributes: ["fromMe", "body"],
            limit: 20
          });
          const bloco: string[] = [];
          for (const m of recentes || []) {
            if (m.fromMe) break;
            bloco.push(m.body);
          }
          soRecibo = bloco.length > 0 && bloco.every(b => respostaNeutra(b));
        }

        if (!ultima?.fromMe && !soRecibo) {
          await pararExecucao(
            execucao,
            MOTIVO_DE_PARADA.respondeu,
            passo.position
          );
          return;
        }

        const silencioMs =
          Date.now() - new Date(ultima.createdAt as any).getTime();
        const faltaMs =
          atrasoEmMs({ delayMinutes: passo.delayMinutes } as any) - silencioMs;

        if (faltaMs > 0) {
          await funilQueue.add("PassoDoFunil", job, {
            delay: faltaMs,
            removeOnComplete: true
          });
          logger.info(
            `[funil] passo ${job.stepId} da execução ${job.runId} adiado ${Math.round(
              faltaMs / 60000
            )} min: ${
              soRecibo
                ? "o cliente só confirmou o recebimento (ok/obrigado) — o silêncio conta desse recibo"
                : "o cliente respondeu, a loja retomou e ele silenciou de novo — o silêncio conta da última fala da loja"
            }`
          );
          return;
        }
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

    const semTemplate = await templateIndisponivel(passo, ticket);
    if (semTemplate) {
      await pararExecucao(execucao, semTemplate, passo.position);
      return;
    }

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

  /*
   * O funil terminou todos os passos. Se o lead NUNCA respondeu, dispara as
   * automações de coluna com o gatilho "funil concluído sem resposta" (ex:
   * mover o card para "Sem retorno"). Best-effort, nunca lança — ver o serviço.
   */
  await DispararAutomacaoDeFunilConcluidoService(execucao);
};

/**
 * ## Guarda 4 — o template existe NA CONEXÃO do atendimento? (2026-11-09)
 *
 * O funil é da empresa; o template é da WABA de cada conexão. Antes, o passo
 * com template saía pela conexão do ticket de qualquer jeito:
 * - Instagram (CB iPhones, conexão 124): sem número oficial, o endereço virava
 *   `//messages` e o axios batia em localhost:80 — ECONNREFUSED ::1:80, a
 *   execução ficava "andando" para sempre (146 presas em 6 empresas);
 * - WhatsApp de outra WABA: #132001 "não existe" a cada passo.
 * Agora a execução PARA com o motivo na tela. Se não deu para consultar a
 * Meta (`null`), segue como antes: não se para funil por instabilidade dela.
 */
const templateIndisponivel = async (
  passo: MessageFunnelStep,
  ticket: any
): Promise<string | null> => {
  if (!passo.templateName || (passo.channel && passo.channel !== "whatsapp")) {
    return null;
  }
  if (!CANAIS_COM_TEMPLATE.includes(ticket?.whatsapp?.channel)) {
    return MOTIVO_DE_PARADA.canalSemTemplate;
  }
  const conexao = await Whatsapp.findByPk(ticket.whatsappId);
  if (!conexao) return null;
  const aprovado = await templateAprovadoNaConexao(
    conexao,
    passo.templateName,
    passo.templateLanguage || "pt_BR"
  );
  return aprovado === false ? MOTIVO_DE_PARADA.templateIndisponivel : null;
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

  /*
   * "📞 Ligação (IA)": não manda mensagem — pede ao agente que telefone (`agent.call`). O resultado volta por
   * POST /api/funnel-runs/resultado-ligacao e, se atendeu, para a execução. Import tardio: o
   * ControlarAgenteDeIaService puxa o DispatchAutomationWebhook, que tem ciclo de import conhecido.
   */
  if (passo.channel === CANAL_LIGACAO) {
    const { default: ControlarAgenteDeIaService } = await import("../TicketServices/ControlarAgenteDeIaService");
    const r = await ControlarAgenteDeIaService({
      ticketId: ticket.id,
      companyId: execucao.companyId,
      acao: "ligar",
      automacao: origem,
      /*
       * `roteiro` (2026-11-27): o nome do roteiro de ligação cadastrado no painel do agente (retomada, oferta…),
       * guardado no `subject` do passo — campo que só o e-mail usava, por isso sem migration. Sem ele o agente
       * faz a ligação de reagendamento de sempre.
       */
      extra: {
        objetivo: texto,
        funnelRunId: execucao.id,
        stepId: passo.id,
        ...(String(passo.subject || "").trim() ? { roteiro: String(passo.subject).trim().slice(0, 60) } : {})
      }
    });
    logger.info(
      `[funil] ligação do passo ${passo.position} no ticket ${ticket.id}: ${
        r.despachado ? "pedida ao agente" : `NÃO pedida — ${r.motivo}`
      }`
    );
    return;
  }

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

    // Nome do contato ou campo do card ("Valor da promoção"), resolvidos
    // contra este atendimento. Variável que ficaria vazia não envia: a Meta
    // recusaria o template inteiro (132000).
    const variaveis = await variaveisDoTemplateParaOTicket(
      passo.templateVariables,
      ticket
    );
    if (!variaveis.ok) {
      logger.warn(
        `[funil] passo ${passo.position} não enviado no ticket ${ticket.id}: ${variaveis.motivo}`
      );
      return;
    }

    await EnviarTemplatePeloCanal({
      ticket,
      templateName: passo.templateName,
      languageCode: passo.templateLanguage || "pt_BR",
      components: variaveis.components,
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
