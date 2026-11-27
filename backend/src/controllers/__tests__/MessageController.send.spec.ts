/*
 * O defeito que este arquivo trava: `POST /api/messages/send` respondia
 * **200 "Mensagem enviada"** sem enviar nada, quando o corpo era
 * `multipart/form-data` SEM arquivo — porque `upload.array("medias")` entrega
 * `req.files = []` e `[]` é truthy.
 *
 * Provado na produção em 2026-09-10: o agente da ITV Manaus parou de responder
 * às 14:00 UTC e o n8n marcou sucesso em todas as chamadas. Ver
 * `helpers/temMidiaNoEnvio`.
 */
jest.mock("../../services/SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../libs/socket", () => ({ __esModule: true, getIO: jest.fn() }));
jest.mock("../../models/Message", () => ({ __esModule: true, default: {} }));
jest.mock("../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../models/User", () => ({ __esModule: true, default: {} }));
jest.mock("../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../helpers/SetTicketMessagesAsRead", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../helpers/Mustache", () => ({
  __esModule: true,
  default: (texto: string) => texto
}));
jest.mock("../../helpers/apagarUploadNaoEnviado", () => ({
  __esModule: true,
  limparMidiaDoEnvioFalho: jest.fn()
}));
jest.mock("../../helpers/prepararMidiaParaEnvio", () => ({
  __esModule: true,
  prepararMidiaParaEnvio: jest.fn()
}));
jest.mock("../../services/TranscricaoServices/TranscreverAudioService", () => ({
  __esModule: true,
  default: jest.fn(),
  transcricaoConfigurada: () => false
}));
jest.mock("../../services/MessageServices/ListMessagesService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketServices/ShowTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: jest.fn(),
  MANTER_NAO_LIDAS: -2
}));
jest.mock("../../services/TicketServices/UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/TicketServices/AssumirTicketAoResponderService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WbotServices/DeleteWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WbotServices/SendWhatsAppMedia", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WbotServices/SendWhatsAppMessage", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WbotServices/CheckNumber", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WbotServices/CheckIsValidContact", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/WbotServices/GetProfilePicUrl", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/MessageServices/EnviarReacaoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/MessageServices/EnviarLocalizacaoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../services/MessageServices/ConexaoDeRespostaService", () => ({
  __esModule: true,
  default: jest.fn()
}));

// Puxava o banco inteiro pela cadeia ControlarAgenteDeIa -> DispatchAutomationWebhook
// -> CardEmColunaDeFechamento -> database/index, e a suíte nem carregava.
jest.mock("../../services/TicketServices/ComandoEncerrarService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));

import { send } from "../MessageController";
import Whatsapp from "../../models/Whatsapp";
import SendWhatsAppMessage from "../../services/WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "../../services/WbotServices/SendWhatsAppMedia";
import CheckContactNumber from "../../services/WbotServices/CheckNumber";
import GetProfilePicUrl from "../../services/WbotServices/GetProfilePicUrl";
import CreateOrUpdateContactService from "../../services/ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../../services/TicketServices/FindOrCreateTicketService";
import ShowTicketService from "../../services/TicketServices/ShowTicketService";
import ConexaoDeRespostaService from "../../services/MessageServices/ConexaoDeRespostaService";

const mock = (fn: any) => fn as jest.Mock;

const NUMERO = "5511915656962";

const resposta = () => {
  const r: any = {};
  r.send = jest.fn(() => r);
  r.status = jest.fn(() => r);
  r.json = jest.fn(() => r);
  return r;
};

const pedido = (files: any): any => ({
  params: { whatsappId: 49 },
  body: { number: NUMERO, body: "oi" },
  files,
  app: { get: () => ({ messageQueue: { add: jest.fn() } }) }
});

const CONEXAO_DO_TOKEN = { id: 49, companyId: 38, channel: "official" };

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue(CONEXAO_DO_TOKEN);
  // Sem desvio: vale a conexão do token, como sempre foi.
  mock(ConexaoDeRespostaService).mockResolvedValue({
    whatsapp: CONEXAO_DO_TOKEN,
    contact: null
  });
  mock(CheckContactNumber).mockResolvedValue({ jid: `${NUMERO}@s.whatsapp.net` });
  mock(GetProfilePicUrl).mockResolvedValue("");
  mock(CreateOrUpdateContactService).mockResolvedValue({ id: 1, number: NUMERO });
  mock(FindOrCreateTicketService).mockResolvedValue({
    id: 100,
    update: jest.fn()
  });
});

describe("multipart SEM arquivo é mensagem de TEXTO", () => {
  /*
   * O caso do defeito. `upload.array("medias")` entrega `[]`, e `[]` é truthy:
   * o `if (medias)` antigo entrava no ramo de mídia, o `Promise.all([].map(...))`
   * não fazia nada, e a rota respondia "Mensagem enviada".
   */
  it("req.files = [] manda o TEXTO, não cai no ramo de mídia", async () => {
    const res = resposta();

    await send(pedido([]) as any, res);

    expect(SendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({ body: "oi" })
    );
    expect(SendWhatsAppMedia).not.toHaveBeenCalled();
  });

  it("e continua respondendo sucesso — agora verdade", async () => {
    const res = resposta();

    await send(pedido([]) as any, res);

    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ mensagem: "Mensagem enviada" })
    );
  });
});

describe("JSON (sem multipart) segue funcionando", () => {
  it("req.files undefined manda o texto", async () => {
    const res = resposta();

    await send(pedido(undefined) as any, res);

    expect(SendWhatsAppMessage).toHaveBeenCalled();
    expect(SendWhatsAppMedia).not.toHaveBeenCalled();
  });
});

describe("multipart COM arquivo continua sendo mídia", () => {
  it("não manda o texto pelo caminho de texto", async () => {
    // A correção não pode ter invertido o caso que sempre funcionou.
    const res = resposta();
    const arquivo = {
      path: "/app/public/x.jpg",
      originalname: "x.jpg",
      mimetype: "image/jpeg"
    };

    await send(pedido([arquivo]) as any, res);

    expect(SendWhatsAppMedia).toHaveBeenCalledWith(
      expect.objectContaining({ media: arquivo })
    );
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
  });
});

describe("resposta a contato de Instagram sai pela conexão de Instagram", () => {
  /*
   * O caso de 2026-09-14: o agente devolveu o IGSID com o token do WhatsApp e
   * a rota mandou pela Cloud API — 200 na hora, 131026 depois, e um segundo
   * atendimento do mesmo contato na conexão errada.
   */
  const IGSID = "1762770565008265";
  const conexaoInstagram = { id: 74, companyId: 38, channel: "instagram" };
  const contatoDoInstagram = { id: 201643, number: IGSID };

  beforeEach(() => {
    mock(ConexaoDeRespostaService).mockResolvedValue({
      whatsapp: conexaoInstagram,
      contact: contatoDoInstagram
    });
  });

  it("o atendimento é aberto (ou reaproveitado) na conexão de Instagram", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body.number = IGSID;

    await send(req as any, res);

    expect(FindOrCreateTicketService).toHaveBeenCalledWith(
      contatoDoInstagram,
      74,
      -2, // MANTER_NAO_LIDAS: resposta do agente não zera a não lida
      38
    );
    expect(SendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({ body: "oi" })
    );
  });

  it("não passa o IGSID pelo CheckContactNumber nem regrava o contato", async () => {
    // O CreateOrUpdate sobrescreveria a foto do Instagram com o nopicture.png
    // do canal oficial.
    const res = resposta();
    const req = pedido(undefined);
    req.body.number = IGSID;

    await send(req as any, res);

    expect(CheckContactNumber).not.toHaveBeenCalled();
    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
  });

  it("a régua recebe o número só com dígitos e a conexão do token", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body.number = "+55 (11) 91565-6962";

    await send(req as any, res);

    expect(ConexaoDeRespostaService).toHaveBeenCalledWith({
      number: "5511915656962",
      companyId: 38,
      conexaoDoToken: CONEXAO_DO_TOKEN
    });
  });
});

describe("ticketId no corpo: a resposta sai por AQUELE atendimento", () => {
  /*
   * O webhook que avisa o agente já leva o ticketId; quem o devolve está
   * dizendo de qual conversa responde. É o caminho certo — o roteamento por
   * número é o fallback para quem não manda.
   */
  const ticketDoInstagram = {
    id: 101377,
    whatsappId: 74,
    contact: { id: 201643, number: "1762770565008265" },
    whatsapp: { id: 74, channel: "instagram" },
    update: jest.fn()
  };

  beforeEach(() => {
    mock(ShowTicketService).mockResolvedValue(ticketDoInstagram);
  });

  it("usa o ticket informado e não adivinha nem cria nada", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body = { ticketId: 101377, body: "oi" };

    await send(req as any, res);

    expect(ShowTicketService).toHaveBeenCalledWith(101377, 38);
    expect(ConexaoDeRespostaService).not.toHaveBeenCalled();
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
    expect(SendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({ ticket: ticketDoInstagram, body: "oi" })
    );
  });

  it("dispensa o number quando há ticketId", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body = { ticketId: 101377, body: "oi" };

    await send(req as any, res);

    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ mensagem: "Mensagem enviada" })
    );
  });

  it("a resposta diz por onde saiu: ticketId e whatsappId", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body = { ticketId: 101377, body: "oi" };

    await send(req as any, res);

    expect(res.send).toHaveBeenCalledWith({
      mensagem: "Mensagem enviada",
      ticketId: 101377,
      whatsappId: 74
    });
  });

  it("ticket de outra empresa é recusado — o token só autentica", async () => {
    // ShowTicketService lança para empresa diferente; a rota não pode engolir.
    mock(ShowTicketService).mockRejectedValue(
      new Error("Não é possível consultar registros de outra empresa")
    );
    const res = resposta();
    const req = pedido(undefined);
    req.body = { ticketId: 999, body: "oi" };

    await expect(send(req as any, res)).rejects.toBeTruthy();
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
  });

  it("ticket sem conexão é recusado com o motivo", async () => {
    mock(ShowTicketService).mockResolvedValue({
      ...ticketDoInstagram,
      whatsappId: null,
      whatsapp: null
    });
    const res = resposta();
    const req = pedido(undefined);
    req.body = { ticketId: 101377, body: "oi" };

    const erro: any = await send(req as any, res).catch(e => e);

    expect(String(erro.message)).toMatch(/sem conexão/);
    expect(SendWhatsAppMessage).not.toHaveBeenCalled();
  });
});

describe("sem ticketId, a resposta também devolve os ids", () => {
  it("o ticket criado/reaproveitado e a conexão do token", async () => {
    const res = resposta();

    await send(pedido(undefined) as any, res);

    expect(res.send).toHaveBeenCalledWith({
      mensagem: "Mensagem enviada",
      ticketId: 100,
      whatsappId: 49
    });
  });
});

describe("fixarConexao: fica no número do token, sem o desvio para o outro número", () => {
  /*
   * Maxtec/Protec 15/11: o agente separa uma conversa por número. O follow-up da
   * conversa da Protec não leva ticketId; a régua da "última recebida" mandava
   * pelo outro número (a cliente tinha falado por último lá) e a cutucada caía
   * no chat em que a outra loja já tinha agendado.
   */
  const outraLoja = { id: 70, companyId: 38, channel: "official" };

  beforeEach(() => {
    // A régua desviaria para o outro número da empresa.
    mock(ConexaoDeRespostaService).mockResolvedValue({
      whatsapp: outraLoja,
      contact: { id: 7, number: NUMERO }
    });
  });

  it.each([true, "true", "1"])("fixarConexao=%p: atendimento no número do token", async (valor) => {
    const res = resposta();
    const req = pedido(undefined);
    req.body.fixarConexao = valor;

    await send(req as any, res);

    expect(FindOrCreateTicketService).toHaveBeenCalledWith(expect.anything(), 49, -2, 38);
    expect(res.send).toHaveBeenCalledWith(expect.objectContaining({ whatsappId: 49 }));
  });

  it("sem a flag (ou 'false'), a régua continua valendo — quem tem um token só não muda", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body.fixarConexao = "false";

    await send(req as any, res);

    expect(FindOrCreateTicketService).toHaveBeenCalledWith(expect.anything(), 70, -2, 38);
  });

  it("contato de Instagram segue indo pelo Instagram mesmo com a flag (troca de canal não é desvio de número)", async () => {
    const conexaoInstagram = { id: 74, companyId: 38, channel: "instagram" };
    const contatoIg = { id: 201643, number: "1762770565008265" };
    mock(ConexaoDeRespostaService).mockResolvedValue({ whatsapp: conexaoInstagram, contact: contatoIg });
    const res = resposta();
    const req = pedido(undefined);
    req.body.number = "1762770565008265";
    req.body.fixarConexao = "true";

    await send(req as any, res);

    expect(FindOrCreateTicketService).toHaveBeenCalledWith(contatoIg, 74, -2, 38);
    expect(CheckContactNumber).not.toHaveBeenCalled();
  });
});

describe("botoes — a pergunta de escolha do agente", () => {
  it("repassa as opções para o envio do texto (JSON)", async () => {
    const res = resposta();
    const req = pedido(undefined);
    req.body = { number: NUMERO, body: "Qual unidade?", botoes: ["Jucati", "Lajedo", "Jupi"] };

    await send(req as any, res);

    expect(SendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({ opcoes: ["Jucati", "Lajedo", "Jupi"] })
    );
  });

  it("aceita string JSON (multipart)", async () => {
    const res = resposta();
    const req = pedido([]);
    req.body = { number: NUMERO, body: "Qual unidade?", botoes: '["Jucati","Lajedo"]' };

    await send(req as any, res);

    expect(SendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({ opcoes: ["Jucati", "Lajedo"] })
    );
  });

  it("sem botoes, opcoes vazia (texto de sempre)", async () => {
    const res = resposta();

    await send(pedido(undefined) as any, res);

    expect(SendWhatsAppMessage).toHaveBeenCalledWith(
      expect.objectContaining({ opcoes: [] })
    );
  });
});

describe("várias mídias com legenda: a legenda vai só no 1º anexo", () => {
  /*
   * i9 Informática 16/11: produto com 2 fotos chegava com a descrição inteira
   * embaixo de cada foto. O body é a legenda do ENVIO, não de cada arquivo.
   */
  const foto = (n: number) => ({
    path: `/app/public/f${n}.jpg`,
    originalname: `f${n}.jpg`,
    mimetype: "image/jpeg"
  });

  it("canal oficial: 1º anexo com o body, os outros sem legenda", async () => {
    const res = resposta();
    const req = pedido([foto(1), foto(2), foto(3)]);
    req.body.body = "Notebook ASUS Vivobook - R$ 3.499";

    await send(req as any, res);

    const chamadas = mock(SendWhatsAppMedia).mock.calls.map(c => c[0]);
    expect(chamadas).toHaveLength(3);
    const porArquivo = Object.fromEntries(
      chamadas.map((c: any) => [c.media.originalname, c.body])
    );
    expect(porArquivo).toEqual({
      "f1.jpg": "Notebook ASUS Vivobook - R$ 3.499",
      "f2.jpg": "",
      "f3.jpg": ""
    });
    expect(res.send).toHaveBeenCalledWith(
      expect.objectContaining({ mensagem: "Mensagem enviada" })
    );
  });

  it("uma mídia só continua com a legenda", async () => {
    const res = resposta();

    await send(pedido([foto(1)]) as any, res);

    expect(SendWhatsAppMedia).toHaveBeenCalledWith(
      expect.objectContaining({ body: "oi" })
    );
  });
});
