/*
 * O eco do app do Instagram: o dono responde uma DM pelo celular e o CRM tem
 * de gravar a resposta e pausar o agente de IA — o mesmo que o
 * `smb_message_echoes` da Coexistência faz no WhatsApp.
 *
 * Levantado em 2026-09-14: "respondi pelo app e o agente não travou". Todo
 * `is_echo` era descartado, inclusive o que não tinha saído do CRM.
 */
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../WABAServices/DispatchOfficialIntegration", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketServices/AcceptTicketFromPhoneReply", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../LeadOriginServices/DetectarOrigemDoLeadService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../LeadOriginServices/MarcarLeadOrganicoService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock(
  "../../TicketDistributionServices/DistribuirAtendimentoService",
  () => ({ __esModule: true, default: jest.fn() })
);
jest.mock("../instagramApi", () => ({
  __esModule: true,
  fetchInstagramProfile: jest.fn()
}));
jest.mock("../../../helpers/isSafePublicUrl", () => ({
  __esModule: true,
  default: () => true
}));
jest.mock("../../../helpers/retentativaDeRede", () => ({
  __esModule: true,
  comRetentativaDeRede: (fn: any) => fn()
}));

import HandleInstagramWebhook from "../HandleInstagramWebhook";
import Whatsapp from "../../../models/Whatsapp";
import Message from "../../../models/Message";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../../WABAServices/DispatchOfficialIntegration";
import AcceptTicketFromPhoneReply from "../../TicketServices/AcceptTicketFromPhoneReply";
import { fetchInstagramProfile } from "../instagramApi";

const mock = (fn: any) => fn as jest.Mock;

const CONTA = "17841423621880371";
const CLIENTE = "1762770565008265";
const conexao = { id: 74, companyId: 1, channel: "instagram" };
const ticket = { id: 101377, status: "pending", update: jest.fn() };

const entrada = (evento: any) => ({ id: CONTA, messaging: [evento] });

const ecoDoApp = (mid = "mid-do-app") => ({
  sender: { id: CONTA },
  recipient: { id: CLIENTE },
  timestamp: 1789394000000,
  message: { mid, is_echo: true, text: "oi, sou eu no celular" }
});

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findOne).mockResolvedValue(conexao);
  mock(Message.findByPk).mockResolvedValue(null);
  mock(fetchInstagramProfile).mockResolvedValue({ username: "carloscarrilhoo" });
  mock(CreateOrUpdateContactService).mockResolvedValue({
    id: 201643,
    number: CLIENTE
  });
  mock(FindOrCreateTicketService).mockResolvedValue(ticket);
});

describe("eco que NÃO saiu do CRM é a resposta pelo app", () => {
  it("grava como fromMe, com autoria 'pelo celular' e ack 2", async () => {
    await HandleInstagramWebhook(entrada(ecoDoApp()));

    expect(CreateMessageService).toHaveBeenCalledWith(
      expect.objectContaining({
        companyId: 1,
        messageData: expect.objectContaining({
          id: "mid-do-app",
          ticketId: 101377,
          body: "oi, sou eu no celular",
          fromMe: true,
          origin: "phone",
          ack: 2
        })
      })
    );
  });

  it("o contato é o RECIPIENT, não o sender (que é a própria conta)", async () => {
    await HandleInstagramWebhook(entrada(ecoDoApp()));

    expect(CreateOrUpdateContactService).toHaveBeenCalledWith(
      expect.objectContaining({ number: CLIENTE, companyId: 1, whatsappId: 74 })
    );
    expect(fetchInstagramProfile).toHaveBeenCalledWith(conexao, CLIENTE);
  });

  it("leva o atendimento para Equipe, como a resposta pelo celular no WhatsApp", async () => {
    await HandleInstagramWebhook(entrada(ecoDoApp()));

    expect(AcceptTicketFromPhoneReply).toHaveBeenCalledWith(ticket, 1, "Instagram");
  });

  it("avisa o agente com fromMe e source smb_app — é isso que o pausa", async () => {
    await HandleInstagramWebhook(entrada(ecoDoApp()));

    expect(DispatchOfficialIntegration).toHaveBeenCalledWith(
      expect.objectContaining({
        whatsapp: conexao,
        ticket,
        source: "smb_app",
        channel: "instagram",
        message: expect.objectContaining({ fromMe: true, body: "oi, sou eu no celular" })
      })
    );
  });
});

describe("eco do que o próprio CRM mandou continua descartado", () => {
  it("mid já no banco: não grava de novo nem avisa o agente", async () => {
    // SendTextMessageInstagram já gravou com esse mid.
    mock(Message.findByPk).mockResolvedValue({ id: "mid-do-crm" });

    await HandleInstagramWebhook(entrada(ecoDoApp("mid-do-crm")));

    expect(CreateMessageService).not.toHaveBeenCalled();
    expect(DispatchOfficialIntegration).not.toHaveBeenCalled();
    expect(AcceptTicketFromPhoneReply).not.toHaveBeenCalled();
  });
});

describe("mensagem recebida do cliente não mudou", () => {
  it("segue gravando como fromMe: false, sem passar pelo aceite", async () => {
    await HandleInstagramWebhook(
      entrada({
        sender: { id: CLIENTE },
        recipient: { id: CONTA },
        timestamp: 1789394000000,
        message: { mid: "mid-do-cliente", text: "teste" }
      })
    );

    expect(CreateMessageService).toHaveBeenCalledWith(
      expect.objectContaining({
        messageData: expect.objectContaining({ fromMe: false, body: "teste" })
      })
    );
    expect(AcceptTicketFromPhoneReply).not.toHaveBeenCalled();
  });
});
