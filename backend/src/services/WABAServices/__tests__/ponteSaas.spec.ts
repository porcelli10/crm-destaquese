/*
 * Conexão `somentePonte` — a do SaaS de agentes (2026-09-25).
 *
 * O SaaS usa o nosso app da Meta, e a callback do app é daqui. A mensagem do
 * cliente dele passava pelo caminho normal e virava contato, ticket e mensagem
 * no CRM — aparecia no painel da empresa de integração. A regra agora: para
 * essas conexões o CRM repassa o evento cru e NÃO GRAVA NADA.
 *
 * Os testes abaixo cobrem as duas metades: nada é gravado, e o evento chega
 * inteiro do outro lado.
 */

jest.mock("../../../libs/socket", () => ({ getIO: jest.fn(() => ({ to: () => ({ emit: jest.fn() }) })) }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), findAll: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/QueueIntegrations", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("axios", () => ({ __esModule: true, default: { post: jest.fn() } }));
jest.mock("../whatsappOfficialApi", () => ({
  __esModule: true,
  downloadOfficialMedia: jest.fn(),
  getOfficialMediaUrl: jest.fn()
}));
jest.mock("../../ContactServices/CreateOrUpdateContactService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/FindOrCreateTicketService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../MessageServices/CreateMessageService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../DispatchOfficialIntegration", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../AplicarEdicaoOuRemocao", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../AplicarReacao", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/DispatchAutomationWebhook", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/AcceptTicketFromPhoneReply", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketServices/SaveTicketReferralService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../LeadOriginServices/DetectarOrigemDoLeadService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../LeadOriginServices/MarcarLeadOrganicoService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../TicketDistributionServices/DistribuirAtendimentoService", () => ({ __esModule: true, default: jest.fn() }));

import axios from "axios";
import HandleOfficialWebhook from "../HandleOfficialWebhook";
import HandleHistorySync, { HandleSmbAppStateSync } from "../HandleHistorySync";
import EncaminharPonteService from "../EncaminharPonteService";
import Whatsapp from "../../../models/Whatsapp";
import Message from "../../../models/Message";
import QueueIntegrations from "../../../models/QueueIntegrations";
import CreateOrUpdateContactService from "../../ContactServices/CreateOrUpdateContactService";
import FindOrCreateTicketService from "../../TicketServices/FindOrCreateTicketService";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import DispatchOfficialIntegration from "../DispatchOfficialIntegration";
import { getOfficialMediaUrl } from "../whatsappOfficialApi";

const mock = (fn: any) => fn as jest.Mock;

const URL_SAAS = "https://saas.exemplo/api/webhook/api2/loja?t=abc";

const conexao = (extra: any = {}) =>
  ({
    id: 90,
    companyId: 7,
    officialWabaId: "WABA9",
    officialPhoneNumberId: "PN9",
    integrationId: 5,
    somentePonte: true,
    ...extra
  } as any);

const mensagemRecebida = {
  metadata: { phone_number_id: "PN9", display_phone_number: "5511900000000" },
  contacts: [{ wa_id: "5511988887777", profile: { name: "Ana" } }],
  messages: [
    {
      id: "wamid.RECEBIDA",
      from: "5511988887777",
      timestamp: "1790000000",
      type: "image",
      image: { id: "MIDIA1", mime_type: "image/jpeg" }
    }
  ]
};

const eco = {
  metadata: { phone_number_id: "PN9" },
  message_echoes: [
    { id: "wamid.ECO", from: "5511900000000", to: "5511988887777", type: "text", text: { body: "oi" } }
  ]
};

const status = {
  metadata: { phone_number_id: "PN9" },
  statuses: [{ id: "wamid.QUALQUER", status: "read" }]
};

/** Nada disto pode acontecer numa conexão ponte. */
const nadaGravado = () => {
  expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
  expect(FindOrCreateTicketService).not.toHaveBeenCalled();
  expect(CreateMessageService).not.toHaveBeenCalled();
  expect(DispatchOfficialIntegration).not.toHaveBeenCalled();
  expect(getOfficialMediaUrl).not.toHaveBeenCalled();
  expect(Message.findByPk).not.toHaveBeenCalled();
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findOne).mockResolvedValue(conexao());
  mock(QueueIntegrations.findByPk).mockResolvedValue({
    type: "webhook",
    urlN8N: URL_SAAS
  });
  mock(axios.post).mockResolvedValue({ status: 200 });
});

describe("webhook oficial numa conexão só ponte", () => {
  it("mensagem recebida: repassa crua e não grava contato, ticket, mensagem nem mídia", async () => {
    await HandleOfficialWebhook(mensagemRecebida, "messages");

    nadaGravado();
    expect(axios.post).toHaveBeenCalledTimes(1);
    const [url, corpo] = mock(axios.post).mock.calls[0];
    expect(url).toBe(URL_SAAS);
    // Formato do webhook da Meta, com o id da mídia — quem baixa é o SaaS.
    expect(corpo).toEqual({
      object: "whatsapp_business_account",
      entry: [{ id: "WABA9", changes: [{ field: "messages", value: mensagemRecebida }] }]
    });
  });

  it("eco do celular (Coexistência): repassa com o field certo e não grava", async () => {
    await HandleOfficialWebhook(eco, "smb_message_echoes");

    nadaGravado();
    expect(mock(axios.post).mock.calls[0][1].entry[0].changes[0]).toEqual({
      field: "smb_message_echoes",
      value: eco
    });
  });

  it("status de entrega: repassa e não procura mensagem aqui", async () => {
    await HandleOfficialWebhook(status, "messages");

    nadaGravado();
    expect(axios.post).toHaveBeenCalledTimes(1);
  });

  it("sem integração de webhook: descarta, e mesmo assim NÃO cai no caminho normal", async () => {
    mock(QueueIntegrations.findByPk).mockResolvedValue(null);

    await HandleOfficialWebhook(mensagemRecebida, "messages");

    nadaGravado();
    expect(axios.post).not.toHaveBeenCalled();
  });
});

describe("conexão normal (a de todo cliente do CRM)", () => {
  it("não é afetada: segue gravando e não usa a ponte", async () => {
    mock(Whatsapp.findOne).mockResolvedValue(conexao({ somentePonte: false }));

    await HandleOfficialWebhook(status, "messages");

    expect(Message.findByPk).toHaveBeenCalledWith("wamid.QUALQUER");
    expect(axios.post).not.toHaveBeenCalled();
  });
});

describe("EncaminharPonteService", () => {
  it("integração que não é webhook/n8n não recebe nada", async () => {
    mock(QueueIntegrations.findByPk).mockResolvedValue({ type: "typebot", urlN8N: URL_SAAS });

    expect(await EncaminharPonteService(conexao(), "messages", status)).toBe(false);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("devolve true quando o outro lado aceitou", async () => {
    expect(await EncaminharPonteService(conexao(), "messages", status)).toBe(true);
  });
});

describe("histórico e contatos do app numa conexão só ponte", () => {
  it("o histórico não é importado", async () => {
    await HandleHistorySync({ metadata: { phone_number_id: "PN9" }, history: [{}] });

    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
    expect(CreateMessageService).not.toHaveBeenCalled();
    expect(FindOrCreateTicketService).not.toHaveBeenCalled();
  });

  it("os contatos do app não são criados", async () => {
    await HandleSmbAppStateSync({
      metadata: { phone_number_id: "PN9" },
      state_sync: [{ contact: { phone_number: "5511988887777", full_name: "Ana" } }]
    });

    expect(CreateOrUpdateContactService).not.toHaveBeenCalled();
  });
});
