/*
 * Botões na pergunta de escolha do agente (unidade: Jucati / Lajedo / Jupi).
 * Sai como mensagem interativa; o que a Meta recusar pelo FORMATO cai para o
 * texto de sempre, e qualquer outro erro sobe (o texto falharia igual, ou a
 * interativa pode ter sido entregue — 131000).
 */
jest.mock("../whatsappOfficialApi", () => ({
  __esModule: true,
  sendOfficialText: jest.fn(async () => "wamid.TEXTO"),
  sendOfficialInteractive: jest.fn(async () => "wamid.BOTOES")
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
import { sendOfficialInteractive, sendOfficialText } from "../whatsappOfficialApi";
import CreateMessageService from "../../MessageServices/CreateMessageService";
import Whatsapp from "../../../models/Whatsapp";

const mock = (fn: any) => fn as jest.Mock;

const ticket: any = {
  id: 42,
  companyId: 21,
  whatsappId: 33,
  contact: { number: "5587999998888", name: "Ana" },
  update: jest.fn()
};

const UNIDADES = ["Jucati", "Lajedo", "Jupi"];

beforeEach(() => {
  jest.clearAllMocks();
  mock(Whatsapp.findByPk).mockResolvedValue({ id: 33 });
  mock(sendOfficialText).mockResolvedValue("wamid.TEXTO");
  mock(sendOfficialInteractive).mockResolvedValue("wamid.BOTOES");
});

it("com opções, manda os botões e grava a mensagem com o texto", async () => {
  await SendTextMessageOfficial({ body: "Qual unidade fica melhor?", ticket, opcoes: UNIDADES });

  expect(sendOfficialText).not.toHaveBeenCalled();
  const enviado = mock(sendOfficialInteractive).mock.calls[0][0];
  expect(enviado.interactive.type).toBe("button");
  expect(enviado.interactive.action.buttons.map((b: any) => b.reply.title)).toEqual(UNIDADES);

  const gravada = mock(CreateMessageService).mock.calls[0][0].messageData;
  expect(gravada.id).toBe("wamid.BOTOES");
  expect(gravada.body).toBe("Qual unidade fica melhor?");
});

it("sem opções, o texto de sempre", async () => {
  await SendTextMessageOfficial({ body: "Oi", ticket });

  expect(sendOfficialInteractive).not.toHaveBeenCalled();
  expect(sendOfficialText).toHaveBeenCalled();
});

it("opções que não cabem na Meta = texto", async () => {
  await SendTextMessageOfficial({ body: "Qual?", ticket, opcoes: ["Só uma"] });

  expect(sendOfficialInteractive).not.toHaveBeenCalled();
  expect(sendOfficialText).toHaveBeenCalled();
});

it("Meta recusa o formato (131009) → cai para o texto", async () => {
  mock(sendOfficialInteractive).mockRejectedValue({ response: { data: { error: { code: 131009 } } } });

  await SendTextMessageOfficial({ body: "Qual unidade?", ticket, opcoes: UNIDADES });

  expect(sendOfficialText).toHaveBeenCalled();
  expect(mock(CreateMessageService).mock.calls[0][0].messageData.id).toBe("wamid.TEXTO");
});

it("131000 NÃO cai para o texto (a interativa pode ter sido entregue)", async () => {
  mock(sendOfficialInteractive).mockRejectedValue({ response: { data: { error: { code: 131000 } } } });

  await expect(
    SendTextMessageOfficial({ body: "Qual unidade?", ticket, opcoes: UNIDADES })
  ).rejects.toBeTruthy();
  expect(sendOfficialText).not.toHaveBeenCalled();
});
