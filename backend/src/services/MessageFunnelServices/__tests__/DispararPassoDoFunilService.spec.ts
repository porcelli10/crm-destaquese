/*
 * As guardas do funil, que são o que impede uma sequência agendada de
 * atropelar a conversa.
 *
 * Elas rodam NA HORA DO DISPARO, e não no agendamento: uma sequência não sabe
 * o que aconteceu depois que foi agendada, e o que costuma acontecer é alguém
 * responder. Há um caso real no repositório do agente (Claudio/iC Store,
 * 31/07) em que o follow-up cutucou o cliente três vezes por cima do atendente.
 */
const runFindByPk = jest.fn();
const stepFindByPk = jest.fn();
const stepCount = jest.fn();
const funnelFindByPk = jest.fn();
const messageFindOne = jest.fn();
const messageFindAll = jest.fn();
const ticketTagFindOne = jest.fn();
const companyFindByPk = jest.fn();
const funilQueueAdd = jest.fn();
const whatsappFindByPk = jest.fn();
const templateAprovado = jest.fn();

/* Expediente das 00:00 às 23:59 todo dia: os testes de guarda não dependem da hora em que rodam. */
const SEMPRE_ABERTO = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday"
].map(weekdayEn => ({ weekdayEn, startTime: "00:00", endTime: "23:59" }));

jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: (...a: any[]) => companyFindByPk(...a) }
}));

jest.mock("../../../libs/funilQueue", () => ({
  __esModule: true,
  default: { add: (...a: any[]) => funilQueueAdd(...a) }
}));

/*
 * Mockado pelo mesmo motivo dos outros specs: o serviço novo importa
 * RunEnterAutomationsService, que arrasta EmitTicketUpdate -> libs/socket ->
 * config/auth, e config/auth LANÇA sem JWT_SECRET no load do módulo. Sem o
 * mock, a suíte nem carrega. A conclusão do funil só precisa saber que ele é
 * chamado — o comportamento dele tem spec próprio.
 */
jest.mock("../DispararAutomacaoDeFunilConcluidoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined)
}));

jest.mock("../../../models/MessageFunnelRun", () => ({
  __esModule: true,
  default: { findByPk: (...a: any[]) => runFindByPk(...a) }
}));

jest.mock("../../../models/MessageFunnelStep", () => ({
  __esModule: true,
  default: {
    findByPk: (...a: any[]) => stepFindByPk(...a),
    count: (...a: any[]) => stepCount(...a)
  }
}));

jest.mock("../../../models/MessageFunnel", () => ({
  __esModule: true,
  default: { findByPk: (...a: any[]) => funnelFindByPk(...a) }
}));

jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: {
    findOne: (...a: any[]) => messageFindOne(...a),
    findAll: (...a: any[]) => messageFindAll(...a)
  }
}));

jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => ticketTagFindOne(...a) }
}));

jest.mock("../../../models/MediaAsset", () => ({ __esModule: true, default: {} }));

jest.mock("../../TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WbotServices/SendWhatsAppMedia", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../SmsServices/SendSmsService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ ok: true, segmentos: 1 })
}));
jest.mock("../../EmailServices/SendEmailService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ ok: true })
}));
jest.mock("../../TemplateServices/EnviarTemplatePeloCanal", () => ({
  __esModule: true,
  CANAIS_COM_TEMPLATE: ["official", "iasolution"],
  default: jest.fn()
}));
jest.mock("../../TemplateServices/BuscarCorpoDoTemplateService", () => ({
  __esModule: true,
  templateAprovadoNaConexao: (...a: any[]) => templateAprovado(...a)
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: (...a: any[]) => whatsappFindByPk(...a) }
}));

jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import DispararPassoDoFunilService from "../DispararPassoDoFunilService";
import ShowTicketService from "../../TicketServices/ShowTicketService";
import SendWhatsAppMessage from "../../WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "../../WbotServices/SendWhatsAppMedia";
import EnviarTemplatePeloCanal from "../../TemplateServices/EnviarTemplatePeloCanal";

const mostrarTicket = ShowTicketService as jest.Mock;
const mandarTexto = SendWhatsAppMessage as jest.Mock;
const mandarMidia = SendWhatsAppMedia as jest.Mock;
const mandarTemplate = EnviarTemplatePeloCanal as jest.Mock;

const JOB = { runId: 7, stepId: 3, companyId: 21, ticketId: 99 };

const execucaoFalsa = (over: any = {}) => ({
  id: 7,
  companyId: 21,
  funnelId: 4,
  funnelName: "Boas-vindas",
  ticketId: 99,
  tagId: 250,
  status: "andando",
  startedAt: new Date("2026-09-02T10:00:00Z"),
  update: jest.fn().mockResolvedValue(undefined),
  ...over
});

const passoFalso = (over: any = {}) => ({
  id: 3,
  position: 0,
  channel: "whatsapp",
  delayMinutes: 0,
  body: "olá {{name}}",
  active: true,
  media: null,
  templateName: null,
  ...over
});

describe("DispararPassoDoFunilService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    companyFindByPk.mockResolvedValue({ id: 21, schedules: SEMPRE_ABERTO });

    /*
     * `mockReset`, e não só o `clearAllMocks` acima: ele NÃO esvazia a fila de
     * `mockResolvedValueOnce`. O teste do template não chega a consultar a
     * última mensagem do cliente (o template atravessa a janela), então o
     * `once` que sobrava vazava para o teste seguinte e ele lia "o cliente
     * respondeu" — falha que não tem nada a ver com o que ele mede.
     */
    messageFindOne.mockReset();

    ticketTagFindOne.mockResolvedValue({ id: 1 }); // ainda na coluna
    messageFindOne.mockResolvedValue(null); // ninguém respondeu, janela conferida abaixo
    messageFindAll.mockResolvedValue([]); // nenhuma fala do cliente decide nada
    funnelFindByPk.mockResolvedValue({ id: 4, stopOnReply: true });
    stepCount.mockResolvedValue(0); // era o último passo
    stepFindByPk.mockResolvedValue(passoFalso());
    whatsappFindByPk.mockResolvedValue({ id: 48, channel: "official" });
    templateAprovado.mockResolvedValue(true);
    mostrarTicket.mockResolvedValue({
      id: 99,
      contact: { name: "Ana", number: "5511999998888", email: "a@b.c" },
      whatsapp: { channel: "uazapi" } // canal SEM janela, salvo onde o teste diz
    });
  });

  describe("a execução manda em tudo", () => {
    /*
     * É este ramo que cumpre "janela fechada encerra a sequência" sem mexer na
     * fila: os passos seguintes continuam agendados, leem a linha e desistem.
     */
    it("execução parada não envia nada", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa({ status: "parado" }));

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(stepFindByPk).not.toHaveBeenCalled();
    });

    it("execução que não existe mais não estoura", async () => {
      runFindByPk.mockResolvedValue(null);

      await expect(DispararPassoDoFunilService(JOB)).resolves.toBeUndefined();
      expect(mandarTexto).not.toHaveBeenCalled();
    });
  });

  describe("guarda: o card saiu da coluna", () => {
    it("para a execução com o motivo", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      ticketTagFindOne.mockResolvedValue(null);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: "o card saiu da coluna"
        })
      );
    });
  });

  describe("guarda: o cliente respondeu", () => {
    const minutosAtras = (min: number) => new Date(Date.now() - min * 60000);

    it("para a execução com o motivo quando o CLIENTE falou por último (está esperando a loja)", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      messageFindOne
        .mockResolvedValueOnce({ id: 1 }) // respondeu depois do início
        .mockResolvedValueOnce({ fromMe: false, createdAt: minutosAtras(5) }); // e é a última

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(funilQueueAdd).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: "o cliente respondeu"
        })
      );
    });

    // iBtech 27/10: preço 17:24, cliente 17:25, agente 17:26, silêncio. O funil morria às 18:24.
    it("a LOJA falou por último há menos que o atraso do passo → adia pelo que falta, sem parar", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ delayMinutes: 60 }));
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: true, createdAt: minutosAtras(10) });

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).not.toHaveBeenCalled();
      expect(funilQueueAdd).toHaveBeenCalledTimes(1);
      const [, job, opcoes] = funilQueueAdd.mock.calls[0];
      expect(job).toEqual(JOB);
      expect(opcoes.delay).toBeGreaterThan(49 * 60000);
      expect(opcoes.delay).toBeLessThanOrEqual(50 * 60000);
    });

    it("a LOJA falou por último há mais que o atraso do passo → o passo sai agora", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ delayMinutes: 60 }));
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: true, createdAt: minutosAtras(90) });

      await DispararPassoDoFunilService(JOB);

      expect(funilQueueAdd).not.toHaveBeenCalled();
      expect(mandarTexto).toHaveBeenCalled();
      expect(execucao.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: "parado" })
      );
    });

    // LordFix 18/11: orçamento → "Ok! Obrigada." e o funil morria no passo 0 com "o cliente respondeu".
    it("o cliente só deu RECIBO (ok/obrigada) por último → conta o silêncio desde o recibo, sem parar", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ delayMinutes: 60 }));
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: false, createdAt: minutosAtras(20) });
      messageFindAll
        .mockResolvedValueOnce([{ body: "Ok! Obrigada." }])
        .mockResolvedValueOnce([{ fromMe: false, body: "Ok! Obrigada." }, { fromMe: true, body: "Orçamento: R$ 3.550" }]);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).not.toHaveBeenCalledWith(expect.objectContaining({ status: "parado" }));
      expect(funilQueueAdd).toHaveBeenCalledTimes(1);
      const [, , opcoes] = funilQueueAdd.mock.calls[0];
      expect(opcoes.delay).toBeGreaterThan(39 * 60000);
      expect(opcoes.delay).toBeLessThanOrEqual(40 * 60000);
    });

    it("recibo antigo (mais que o atraso) → o passo sai agora", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ delayMinutes: 60 }));
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: false, createdAt: minutosAtras(90) });
      messageFindAll
        .mockResolvedValueOnce([{ body: "Entendi" }])
        .mockResolvedValueOnce([{ fromMe: false, body: "Entendi" }, { fromMe: true, body: "Orçamento" }]);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });

    it("recibo seguido de pergunta → o cliente espera a loja: para", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: false, createdAt: minutosAtras(5) });
      messageFindAll
        .mockResolvedValueOnce([{ body: "Ok" }, { body: "Fica pronto no mesmo dia" }])
        .mockResolvedValueOnce([{ fromMe: false, body: "Fica pronto no mesmo dia" }, { fromMe: false, body: "Ok" }, { fromMe: true, body: "Orçamento" }]);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(expect.objectContaining({ status: "parado", stoppedReason: "o cliente respondeu" }));
    });

    // Christian - Cellphone Shop 28/10: "Pode realizar o serviço." → a loja "pode sim, em até 3x" → 3 cobranças.
    it("o cliente ACEITOU depois do início → para, mesmo com a loja falando por último", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ delayMinutes: 60 }));
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: true, createdAt: minutosAtras(90) });
      messageFindAll.mockResolvedValue([
        { body: "Entendi. Consegue nova do modelo dele?" },
        { body: "Pode realizar o serviço." }
      ]);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(funilQueueAdd).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: "o cliente aceitou ou recusou"
        })
      );
    });

    it("pergunta de desconto não é aceite → segue a regra do silêncio", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ delayMinutes: 60 }));
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: true, createdAt: minutosAtras(90) });
      messageFindAll.mockResolvedValue([{ body: "E pode fazer um desconto aí ?" }]);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });

    it("atendimento FECHADO depois de o cliente responder → para", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      mostrarTicket.mockResolvedValue({
        id: 99,
        status: "closed",
        contact: { name: "Ana", number: "5511999998888" },
        whatsapp: { channel: "uazapi" }
      });
      messageFindOne
        .mockResolvedValueOnce({ id: 1 })
        .mockResolvedValueOnce({ fromMe: true, createdAt: minutosAtras(90) });
      messageFindAll.mockResolvedValue([{ body: "Ok. Irei às 18h." }]);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: "o atendimento foi fechado depois da resposta do cliente"
        })
      );
    });

    // A loja que fecha logo depois de orçar, sem resposta: a recuperação é o ponto do funil.
    it("atendimento fechado SEM resposta do cliente → o passo sai", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      mostrarTicket.mockResolvedValue({
        id: 99,
        status: "closed",
        contact: { name: "Ana", number: "5511999998888" },
        whatsapp: { channel: "uazapi" }
      });

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });

    it("com `stopOnReply` desligado, a resposta não para", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      funnelFindByPk.mockResolvedValue({ id: 4, stopOnReply: false });
      messageFindOne.mockResolvedValue({ id: 1 });

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });
  });

  describe("guarda: a janela de 24h", () => {
    const comCanalOficial = (ultimaEntrada: Date | null) => {
      mostrarTicket.mockResolvedValue({
        id: 99,
        contact: { name: "Ana", number: "5511999998888" },
        whatsapp: { channel: "official" }
      });
      // 1ª chamada: a guarda de resposta. 2ª: a última mensagem do cliente.
      messageFindOne
        .mockResolvedValueOnce(null)
        .mockResolvedValueOnce(
          ultimaEntrada ? { createdAt: ultimaEntrada } : null
        );
    };

    it("fechada, PARA a sequência inteira", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      comCanalOficial(new Date(Date.now() - 30 * 60 * 60 * 1000));

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: "a janela de 24h fechou"
        })
      );
    });

    it("aberta, envia normalmente", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      comCanalOficial(new Date(Date.now() - 60 * 1000));

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });

    /*
     * Quem configurou um template escolheu a garantia de sair mesmo fora da
     * janela — e aí ela não decide nada.
     */
    it("fechada, o passo COM TEMPLATE sai assim mesmo", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(
        passoFalso({ templateName: "pronto_retirada" })
      );
      comCanalOficial(new Date(Date.now() - 30 * 60 * 60 * 1000));

      await DispararPassoDoFunilService(JOB);

      expect(mandarTemplate).toHaveBeenCalled();
      expect(execucao.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ stoppedReason: "a janela de 24h fechou" })
      );
    });

    /* Só o canal oficial tem janela: nos outros ela não pode barrar nada. */
    it("canal sem janela não é conferido", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });
  });

  describe("mídia", () => {
    it("o áudio da biblioteca vai como NOTA DE VOZ", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      stepFindByPk.mockResolvedValue(
        passoFalso({
          body: "",
          media: {
            id: 5,
            name: "Recado do dono",
            mediaType: "audio",
            mimetype: "audio/ogg",
            size: 90000,
            getDataValue: () => "abc123.ogg"
          }
        })
      );

      await DispararPassoDoFunilService(JOB);

      expect(mandarMidia).toHaveBeenCalledWith(
        expect.objectContaining({ comoNotaDeVoz: true })
      );
    });

    it("a imagem NÃO vai como nota de voz, e leva o nome de exibição", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      stepFindByPk.mockResolvedValue(
        passoFalso({
          media: {
            id: 6,
            name: "Tabela de preços",
            mediaType: "image",
            mimetype: "image/jpeg",
            size: 120000,
            getDataValue: () => "def456.jpg"
          }
        })
      );

      await DispararPassoDoFunilService(JOB);

      const args = mandarMidia.mock.calls[0][0];
      expect(args.comoNotaDeVoz).toBe(false);
      /*
       * O nome de exibição, e não o hash: ele vira o rótulo do arquivo no
       * WhatsApp, e "def456.jpg" chegaria como um arquivo sem nome.
       */
      expect(args.media.originalname).toBe("Tabela de preços.jpg");
    });

    /*
     * A Meta só carrega imagem em template com header de mídia aprovado, e não
     * aceita áudio em template de forma nenhuma. O template vence, e o anexo
     * não vai — mas isso é dito no log, em vez de a mídia sumir calada.
     */
    it("template vence o anexo", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      mostrarTicket.mockResolvedValue({
        id: 99,
        whatsappId: 48,
        contact: { name: "Ana", number: "5511999998888" },
        whatsapp: { channel: "official" }
      });
      stepFindByPk.mockResolvedValue(
        passoFalso({
          templateName: "avaliacao_google",
          media: {
            id: 6,
            name: "Arte",
            mediaType: "image",
            mimetype: "image/jpeg",
            getDataValue: () => "x.jpg"
          }
        })
      );

      await DispararPassoDoFunilService(JOB);

      expect(mandarTemplate).toHaveBeenCalled();
      expect(mandarMidia).not.toHaveBeenCalled();
    });
  });

  describe("o fim da sequência", () => {
    it("sem passo depois deste, a execução é concluída", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepCount.mockResolvedValue(0);

      await DispararPassoDoFunilService(JOB);

      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: "concluido" })
      );
    });

    it("havendo passo depois, ela continua andando", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepCount.mockResolvedValue(2);

      await DispararPassoDoFunilService(JOB);

      expect(execucao.update).not.toHaveBeenCalled();
    });

    /*
     * Passo apagado ou desligado DEPOIS de agendado não para a sequência: quem
     * editou o funil no meio do caminho quis mudar o futuro, não cancelar o
     * que já rodava.
     */
    it("passo que sumiu é pulado, e os seguintes continuam", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(null);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).not.toHaveBeenCalled();
      expect(execucao.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: "parado" })
      );
    });
  });

  /*
   * O funil é da empresa; o template é da WABA de cada conexão (CB iPhones e
   * Cell'K, 06/11). Instagram nem tem template: o envio virava localhost:80.
   */
  describe("guarda: o template existe na conexão do atendimento", () => {
    const comConexao = (channel: string) => {
      mostrarTicket.mockResolvedValue({
        id: 99,
        whatsappId: 48,
        contact: { name: "Ana", number: "5511999998888" },
        whatsapp: { channel }
      });
    };

    it("Instagram com passo de template: PARA com o motivo, sem tentar enviar", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ templateName: "orcamento_followup_1" }));
      comConexao("instagram");

      await DispararPassoDoFunilService(JOB);

      expect(mandarTemplate).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: expect.stringContaining("não envia template")
        })
      );
    });

    it("Instagram com passo de TEXTO segue normal", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      comConexao("instagram");

      await DispararPassoDoFunilService(JOB);

      expect(mandarTexto).toHaveBeenCalled();
    });

    it("template não aprovado na WABA da conexão: PARA com o motivo", async () => {
      const execucao = execucaoFalsa();
      runFindByPk.mockResolvedValue(execucao);
      stepFindByPk.mockResolvedValue(passoFalso({ templateName: "orcamento_followup_1" }));
      comConexao("official");
      templateAprovado.mockResolvedValue(false);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTemplate).not.toHaveBeenCalled();
      expect(execucao.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "parado",
          stoppedReason: expect.stringContaining("não está aprovado")
        })
      );
    });

    it("não deu para consultar a Meta (null): envia como antes", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      stepFindByPk.mockResolvedValue(passoFalso({ templateName: "orcamento_followup_1" }));
      comConexao("official");
      templateAprovado.mockResolvedValue(null);

      await DispararPassoDoFunilService(JOB);

      expect(mandarTemplate).toHaveBeenCalled();
    });

    it("confere pelo idioma do passo, na conexão do ticket", async () => {
      runFindByPk.mockResolvedValue(execucaoFalsa());
      stepFindByPk.mockResolvedValue(passoFalso({ templateName: "orcamento_followup_1" }));
      comConexao("official");

      await DispararPassoDoFunilService(JOB);

      expect(whatsappFindByPk).toHaveBeenCalledWith(48);
      expect(templateAprovado).toHaveBeenCalledWith(
        expect.objectContaining({ id: 48 }),
        "orcamento_followup_1",
        "pt_BR"
      );
      expect(mandarTemplate).toHaveBeenCalled();
    });
  });

  it("nunca lança: um passo que estoura não derruba os das outras pessoas", async () => {
    runFindByPk.mockRejectedValue(new Error("banco fora"));

    await expect(DispararPassoDoFunilService(JOB)).resolves.toBeUndefined();
  });
});

/* ── "📞 Ligação (IA)" (2026-11-24) ─────────────────────────────────────────── */
const controlarAgente = jest.fn();
jest.mock("../../TicketServices/ControlarAgenteDeIaService", () => ({
  __esModule: true,
  default: (...args: any[]) => controlarAgente(...args)
}));

describe("passo de ligação (IA)", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    messageFindOne.mockReset();
    companyFindByPk.mockResolvedValue({ id: 21, schedules: SEMPRE_ABERTO });
    ticketTagFindOne.mockResolvedValue({ id: 1 });
    messageFindOne.mockResolvedValue(null);
    messageFindAll.mockResolvedValue([]);
    funnelFindByPk.mockResolvedValue({ id: 4, stopOnReply: true });
    stepCount.mockResolvedValue(1); // ainda há passos depois
    controlarAgente.mockResolvedValue({ despachado: true });
  });

  it("pede a ligação ao agente com objetivo, execução e passo — e não manda mensagem", async () => {
    runFindByPk.mockResolvedValue(execucaoFalsa());
    stepFindByPk.mockResolvedValue(passoFalso({ channel: "ligacao", body: "remarcar o horário de {{name}}" }));
    mostrarTicket.mockResolvedValue({ id: 99, contact: { name: "Ana", number: "5511999998888" }, whatsapp: { channel: "uazapi" } });

    await DispararPassoDoFunilService(JOB);

    expect(controlarAgente).toHaveBeenCalledWith(
      expect.objectContaining({
        ticketId: 99,
        companyId: 21,
        acao: "ligar",
        extra: { objetivo: "remarcar o horário de Ana", funnelRunId: 7, stepId: 3 }
      })
    );
    expect(mandarTexto).not.toHaveBeenCalled();
    expect(mandarTemplate).not.toHaveBeenCalled();
  });

  it("passo com roteiro: o nome vai no evento; sem roteiro, o campo nem aparece", async () => {
    runFindByPk.mockResolvedValue(execucaoFalsa());
    stepFindByPk.mockResolvedValue(passoFalso({ channel: "ligacao", body: "retomar o contato", subject: "  Retomada  " }));
    mostrarTicket.mockResolvedValue({ id: 99, contact: { name: "Ana", number: "5511999998888" }, whatsapp: { channel: "uazapi" } });

    await DispararPassoDoFunilService(JOB);

    expect(controlarAgente).toHaveBeenCalledWith(
      expect.objectContaining({
        acao: "ligar",
        extra: { objetivo: "retomar o contato", funnelRunId: 7, stepId: 3, roteiro: "Retomada" }
      })
    );
  });

  it("a janela de 24h do WhatsApp não barra a ligação", async () => {
    const execucao = execucaoFalsa();
    runFindByPk.mockResolvedValue(execucao);
    stepFindByPk.mockResolvedValue(passoFalso({ channel: "ligacao", body: "remarcar" }));
    mostrarTicket.mockResolvedValue({ id: 99, contact: { name: "Ana", number: "5511999998888" }, whatsapp: { channel: "official" } });
    messageFindOne.mockResolvedValueOnce(null).mockResolvedValueOnce({ createdAt: new Date(Date.now() - 30 * 60 * 60 * 1000) });

    await DispararPassoDoFunilService(JOB);

    expect(controlarAgente).toHaveBeenCalled();
    expect(execucao.update).not.toHaveBeenCalledWith(expect.objectContaining({ stoppedReason: "a janela de 24h fechou" }));
  });
});
