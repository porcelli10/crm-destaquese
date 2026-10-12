import axios from "axios";
import { enviarEvento, explicarErro } from "../metaConversionsApi";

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
