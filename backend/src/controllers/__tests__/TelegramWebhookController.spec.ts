const findOne = jest.fn();
const handle = jest.fn().mockResolvedValue(undefined);

jest.mock("../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findOne: (...a: any[]) => findOne(...a) }
}));
jest.mock("../../services/TelegramServices/HandleTelegramWebhook", () => ({
  __esModule: true,
  default: (...a: any[]) => handle(...a)
}));
jest.mock("../../utils/logger", () => ({
  logger: { warn: jest.fn(), info: jest.fn(), error: jest.fn() }
}));

import { receber } from "../TelegramWebhookController";

const resposta = () => {
  const res: any = {};
  res.sendStatus = jest.fn().mockReturnValue(res);
  return res;
};

const pedido = (segredo: string | undefined, id = "7") =>
  ({
    params: { whatsappId: id },
    headers: segredo === undefined ? {} : { "x-telegram-bot-api-secret-token": segredo },
    body: { update_id: 1, message: { chat: { id: 55 } } }
  } as any);

describe("TelegramWebhookController.receber", () => {
  beforeEach(() => {
    findOne.mockReset();
    handle.mockClear();
  });

  it("recusa sem o segredo", async () => {
    findOne.mockResolvedValue({ id: 7, telegramWebhookSecret: "abc" });
    const res = resposta();
    await receber(pedido(undefined), res);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(handle).not.toHaveBeenCalled();
  });

  it("recusa segredo errado", async () => {
    findOne.mockResolvedValue({ id: 7, telegramWebhookSecret: "abc" });
    const res = resposta();
    await receber(pedido("abd"), res);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(handle).not.toHaveBeenCalled();
  });

  it("conexão inexistente também é 401 (não revela quais ids existem)", async () => {
    findOne.mockResolvedValue(null);
    const res = resposta();
    await receber(pedido("abc"), res);
    expect(res.sendStatus).toHaveBeenCalledWith(401);
  });

  it("segredo certo responde 200 e processa", async () => {
    const whatsapp = { id: 7, telegramWebhookSecret: "abc" };
    findOne.mockResolvedValue(whatsapp);
    const res = resposta();
    await receber(pedido("abc"), res);
    expect(res.sendStatus).toHaveBeenCalledWith(200);
    await new Promise(r => setImmediate(r));
    expect(handle).toHaveBeenCalledWith(whatsapp, expect.objectContaining({ update_id: 1 }));
  });

  it("id que não é número é 404 sem tocar no banco", async () => {
    const res = resposta();
    await receber(pedido("abc", "x"), res);
    expect(res.sendStatus).toHaveBeenCalledWith(404);
    expect(findOne).not.toHaveBeenCalled();
  });
});
