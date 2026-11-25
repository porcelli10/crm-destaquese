const ticketFake = {
  id: 77,
  uuid: "uuid-77",
  status: "pending",
  queueId: 3,
  userId: null,
  contact: { number: "5511999999999", name: "Cliente" },
  user: null,
  companyId: 1,
  isGroup: false,
  update: jest.fn(),
  reload: jest.fn(),
  save: jest.fn()
};

jest.mock("../ShowTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../FindOrCreateATicketTrakingService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ update: jest.fn(), save: jest.fn() }))
}));
jest.mock("../DispatchTicketAcceptedWebhook", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../SatisfactionSurveyServices/EnviarPesquisaDeSatisfacaoService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue({ enviada: false })
}));
jest.mock("../DispatchAutomationWebhook", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../RemoverEtiquetaDeSuporteService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ removida: false }))
}));
jest.mock("../EnviarSaudacaoAoAceitarService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ enviada: true }))
}));
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ value: "disabled" }))
}));
jest.mock("../../UserServices/ShowUserService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 9, name: "Atendente" }))
}));
jest.mock("../../WhatsappService/ShowWhatsAppService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({ id: 1, greetingMessage: "" }))
}));
jest.mock("../../WbotServices/SendWhatsAppMessage", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../WbotServices/wbotMessageListener", () => ({ verifyMessage: jest.fn() }));
jest.mock("../../../helpers/GetTicketWbot", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/CheckContactOpenTickets", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/SetTicketMessagesAsRead", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../../helpers/lidaSoPeloVendedor", () => ({ lidaSoPeloVendedor: jest.fn(async () => true) }));
jest.mock("../../../libs/socket", () => {
  const cadeia: any = { to: () => cadeia, emit: () => cadeia };
  return { getIO: () => cadeia };
});
jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findOne: jest.fn(async () => null) }
}));
jest.mock("../../../models/Queue", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findByPk: jest.fn(async () => ({ id: 1 })) }
}));

import UpdateTicketService from "../UpdateTicketService";
import ShowTicketService from "../ShowTicketService";
import SetTicketMessagesAsRead from "../../../helpers/SetTicketMessagesAsRead";
import { lidaSoPeloVendedor } from "../../../helpers/lidaSoPeloVendedor";

/*
 * "Só marcar como lida quando o vendedor responder" (2026-11-25): o ACEITE
 * de uma pessoa marca como lida; transferir e o rateio automático, não.
 */
const mock = (fn: any) => fn as jest.Mock;

const rodar = async (estado: any, extras: any) => {
  const t: any = {
    ...ticketFake,
    ...estado,
    update: jest.fn(async (d: any) => Object.assign(t, d)),
    reload: jest.fn(async () => t),
    save: jest.fn()
  };
  mock(ShowTicketService).mockResolvedValue(t);
  await UpdateTicketService({ ticketId: 77, companyId: 1, ...extras } as any);
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(lidaSoPeloVendedor).mockResolvedValue(true);
});

it("aceitar (pessoa, pending -> open) marca como lida", async () => {
  await rodar({ status: "pending" }, { ticketData: { status: "open", userId: 9 }, actionUserId: "9" });
  expect(mock(SetTicketMessagesAsRead)).toHaveBeenCalledTimes(1);
});

it("transferir um atendimento aberto não marca", async () => {
  await rodar(
    { status: "open", userId: 9, user: { id: 9, name: "A" } },
    { ticketData: { userId: 12 }, actionUserId: "9" }
  );
  expect(mock(SetTicketMessagesAsRead)).not.toHaveBeenCalled();
});

it("o rateio automático não marca", async () => {
  await rodar(
    { status: "pending" },
    { ticketData: { status: "open", userId: 9 }, actionUserId: null, actionOrigin: "system", naoPausarAgente: true }
  );
  expect(mock(SetTicketMessagesAsRead)).not.toHaveBeenCalled();
});

it("com a opção desligada, tudo continua marcando", async () => {
  mock(lidaSoPeloVendedor).mockResolvedValue(false);
  await rodar(
    { status: "open", userId: 9, user: { id: 9, name: "A" } },
    { ticketData: { userId: 12 }, actionUserId: "9" }
  );
  expect(mock(SetTicketMessagesAsRead)).toHaveBeenCalledTimes(1);
});
