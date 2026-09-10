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
  default: jest.fn()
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

import { send } from "../MessageController";
import Whatsapp from "../../models/Whatsapp";
import SendWhatsAppMessage from "../../services/WbotServices/SendWhatsAppMessage";
import SendWhatsAppMedia from "../../services/WbotServices/SendWhatsAppMedia";
import CheckContactNumber from "../../services/WbotServices/CheckNumber";
import GetProfilePicUrl from "../../services/WbotServices/GetProfilePicUrl";
import CreateOrUpdateContactService from "../../services/ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../../services/TicketServices/FindOrCreateTicketService";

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

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({
    id: 49,
    companyId: 38,
    channel: "official"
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

    expect(res.send).toHaveBeenCalledWith({ mensagem: "Mensagem enviada" });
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
