import axios from "axios";
import { enviarEvento, explicarErro } from "../metaConversionsApi";
import { hashDaMeta } from "../../../helpers/publicoDaMeta";

jest.mock("axios");
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

const evento = {
  eventName: "LeadSubmitted",
  ctwaClid: "clid-1",
  wabaId: "waba-1"
};

describe("metaConversionsApi", () => {
  beforeEach(() => {
    (axios.post as jest.Mock).mockReset().mockResolvedValue({ data: { events_received: 1 } });
  });

  it("manda test_event_code quando há código de teste", async () => {
    await enviarEvento("ds", "tk", { ...evento, testEventCode: "TEST123" });
    const corpo = (axios.post as jest.Mock).mock.calls[0][1];
    expect(corpo.test_event_code).toBe("TEST123");
  });

  it("sem código de teste, o evento é real (sem test_event_code)", async () => {
    await enviarEvento("ds", "tk", evento);
    const corpo = (axios.post as jest.Mock).mock.calls[0][1];
    expect(corpo).not.toHaveProperty("test_event_code");
  });

  it("modo conversa (padrão) não muda: business_messaging + ctwa_clid", async () => {
    await enviarEvento("ds", "tk", { ...evento, value: 100 });
    const e = (axios.post as jest.Mock).mock.calls[0][1].data[0];
    expect(e.event_name).toBe("LeadSubmitted");
    expect(e.action_source).toBe("business_messaging");
    expect(e.messaging_channel).toBe("whatsapp");
    expect(e.user_data).toEqual({ whatsapp_business_account_id: "waba-1", ctwa_clid: "clid-1" });
    expect(e.custom_data).toEqual({ currency: "BRL", value: 100 });
  });

  it("modo CRM: system_generated, contato em hash e agendamento vira CompleteRegistration", async () => {
    await enviarEvento("ds", "tk", {
      ...evento,
      modo: "crm",
      contato: { phone: "+55 (11) 99999-0000", email: " Ana@B.com ", name: "Ana Lima" }
    });
    const e = (axios.post as jest.Mock).mock.calls[0][1].data[0];
    expect(e.event_name).toBe("CompleteRegistration");
    expect(e.action_source).toBe("system_generated");
    expect(e).not.toHaveProperty("messaging_channel");
    expect(e.user_data).not.toHaveProperty("ctwa_clid");
    expect(e.user_data.ph[0]).toBe(hashDaMeta("5511999990000"));
    expect(e.user_data.em[0]).toBe(hashDaMeta("ana@b.com"));
    expect(e.user_data.fn[0]).toBe(hashDaMeta("ana"));
    expect(e.custom_data.event_source).toBe("crm");
    expect(JSON.stringify(e)).not.toContain("99999");
  });

  it("modo CRM: Purchase mantém o nome e leva o valor", async () => {
    await enviarEvento("ds", "tk", { eventName: "Purchase", modo: "crm", value: 350, contato: { phone: "5511999990000" } });
    const e = (axios.post as jest.Mock).mock.calls[0][1].data[0];
    expect(e.event_name).toBe("Purchase");
    expect(e.custom_data).toMatchObject({ currency: "BRL", value: 350 });
  });

  it("modo CRM sem telefone nem e-mail não envia", async () => {
    await expect(enviarEvento("ds", "tk", { ...evento, modo: "crm", contato: { name: "Ana" } })).rejects.toThrow(/sem telefone/);
    expect(axios.post).not.toHaveBeenCalled();
  });

  it("o erro traz a explicação de error_user_msg, não só 'Invalid parameter'", () => {
    const err = {
      response: {
        data: {
          error: {
            message: "Invalid parameter",
            code: 100,
            error_subcode: 2804132,
            error_user_title: "Fonte inválida",
            error_user_msg: "Este dataset não aceita eventos de mensagens"
          }
        }
      }
    };
    const texto = explicarErro(err);
    expect(texto).toContain("Este dataset não aceita eventos de mensagens");
    expect(texto).toContain("100/2804132");
  });

  it("sem detalhe da Meta, mantém o formato antigo", () => {
    const err = { response: { data: { error: { message: "Invalid parameter", code: 100 } } } };
    expect(explicarErro(err)).toBe("Invalid parameter (code 100)");
  });
});
