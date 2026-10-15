jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
jest.mock("../../../libs/wbot", () => ({ initWASocket: jest.fn() }));
jest.mock("../wbotMessageListener", () => ({ wbotMessageListener: jest.fn() }));
jest.mock("../wbotMonitor", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../UazapiServices/StartUazapiSession", () => ({
  StartUazapiSession: jest.fn()
}));

import { StartWhatsAppSession } from "../StartWhatsAppSession";
import { getIO } from "../../../libs/socket";

// Canais por token: no boot (StartAllWhatsAppsSessions) cada conexão passa por
// aqui. Sem token, a conexão não fala com a origem e não pode virar CONNECTED.
describe("StartWhatsAppSession — canais por token", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getIO as jest.Mock).mockReturnValue({ to: () => ({ emit: jest.fn() }) });
  });

  const conexao = (extra: any) => ({ id: 108, companyId: 9, update: jest.fn(), ...extra });

  it("Instagram sem token fica DISCONNECTED", async () => {
    const w: any = conexao({ channel: "instagram", instagramAccessToken: null });
    await StartWhatsAppSession(w, 9);
    expect(w.update).toHaveBeenCalledWith({ status: "DISCONNECTED" });
    expect(w.update).not.toHaveBeenCalledWith(expect.objectContaining({ status: "CONNECTED" }));
  });

  it("Instagram com token vira CONNECTED", async () => {
    const w: any = conexao({ channel: "instagram", instagramAccessToken: "IGAA..." });
    await StartWhatsAppSession(w, 9);
    expect(w.update).toHaveBeenCalledWith({ status: "CONNECTED", qrcode: "" });
  });

  it("Messenger e Telegram sem token seguem DISCONNECTED", async () => {
    const m: any = conexao({ channel: "messenger", messengerPageToken: null });
    const t: any = conexao({ channel: "telegram", telegramBotToken: null });
    await StartWhatsAppSession(m, 9);
    await StartWhatsAppSession(t, 9);
    expect(m.update).toHaveBeenCalledWith({ status: "DISCONNECTED" });
    expect(t.update).toHaveBeenCalledWith({ status: "DISCONNECTED" });
  });

  it("API oficial continua CONNECTED direto (o token dela não é checado aqui)", async () => {
    const w: any = conexao({ channel: "official" });
    await StartWhatsAppSession(w, 9);
    expect(w.update).toHaveBeenCalledWith({ status: "CONNECTED", qrcode: "" });
  });
});
