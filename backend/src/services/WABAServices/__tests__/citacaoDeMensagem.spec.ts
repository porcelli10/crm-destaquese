/*
 * Responder citando uma mensagem, no canal oficial.
 *
 * Isto NUNCA funcionou nesta operação. O `quotedMsg` chegava ao dispatcher e
 * era descartado: os cinco canais que não são Baileys retornavam ANTES da
 * linha que tratava a citação, e não há nenhuma conexão Baileys cadastrada.
 * Medido em 26/08/2026, na base inteira: **ZERO** das mensagens tinham
 * `quotedMsgId` — 1 milhão de linhas, nenhuma citação.
 *
 * O efeito era duplo e silencioso: o cliente não via a qual mensagem o
 * atendente respondeu, e o painel não tinha o que desenhar.
 */
jest.mock("../whatsappOfficialApi", () => ({
  __esModule: true,
  sendOfficialText: jest.fn(async () => "wamid.NOVA")
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: jest.fn(async () => ({}))
}));
jest.mock("../DispatchOfficialIntegration", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findByPk: jest.fn() }
}));

import SendTextMessageOfficial from "../SendTextMessageOfficial";
import { sendOfficialText } from "../whatsappOfficialApi";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import Whatsapp from "../../../models/Whatsapp";

const mock = (fn: any) => fn as jest.Mock;

const ticket: any = {
  id: 42,
  companyId: 21,
  whatsappId: 33,
  contact: { number: "5511999998888", name: "João" },
  update: jest.fn()
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({ id: 33 });
  mock(sendOfficialText).mockResolvedValue("wamid.NOVA");
});

describe("enviar citando uma mensagem", () => {
  it("manda o wamid da citada no `context`, que é o que o cliente vê", async () => {
    await SendTextMessageOfficial({
      body: "Isso mesmo",
      ticket,
      quotedMsg: { id: "wamid.ORIGINAL" } as any
    });

    expect(mock(sendOfficialText).mock.calls[0][0].quotedWamid).toBe(
      "wamid.ORIGINAL"
    );
  });

  it("grava o vínculo local, que é o que o PAINEL desenha", async () => {
    await SendTextMessageOfficial({
      body: "Isso mesmo",
      ticket,
      quotedMsg: { id: "wamid.ORIGINAL" } as any
    });

    expect(
      mock(CreateMessageService).mock.calls[0][0].messageData.quotedMsgId
    ).toBe("wamid.ORIGINAL");
  });

  it("sem citação, NÃO manda o campo — nem vazio", async () => {
    // `context: { message_id: undefined }` faz a Meta recusar a mensagem
    // inteira; a ausência do campo é o único formato aceito.
    await SendTextMessageOfficial({ body: "Bom dia", ticket });

    expect(mock(sendOfficialText).mock.calls[0][0].quotedWamid).toBeNull();
    expect(
      mock(CreateMessageService).mock.calls[0][0].messageData.quotedMsgId
    ).toBeUndefined();
  });

  /*
   * Citar uma mensagem que não é da Cloud API.
   *
   * A base tem 426 mil mensagens importadas do CRM antigo, cujos ids não são
   * wamid. Mandá-los no `context` faria a Meta recusar o envio inteiro — a
   * resposta não sairia, por causa da citação.
   */
  it("id que não é wamid não vai para a Meta, mas vale no painel", async () => {
    await SendTextMessageOfficial({
      body: "Sobre aquilo",
      ticket,
      quotedMsg: { id: "3AE6732BDD5C9FEA970B" } as any
    });

    expect(mock(sendOfficialText).mock.calls[0][0].quotedWamid).toBeNull();
    // O CRM ainda mostra a qual mensagem o atendente respondeu — melhor do que
    // perder a citação dos dois lados.
    expect(
      mock(CreateMessageService).mock.calls[0][0].messageData.quotedMsgId
    ).toBe("3AE6732BDD5C9FEA970B");
  });
});
