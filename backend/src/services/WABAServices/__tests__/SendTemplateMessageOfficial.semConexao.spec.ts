/*
 * Ticket sem conexão (histórico importado) recebe template pela conexão
 * oficial da empresa — antes morria em ERR_SENDING_WAPP_MSG sem ir à Meta
 * (Kanban "Follow up - Cadencia", empresa 1, 09/11/2026).
 */
const findByPk = jest.fn();
const findOne = jest.fn();
const sendOfficialTemplate = jest.fn();
const createMessage = jest.fn();
const warn = jest.fn();

jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: {
    findByPk: (...a: any[]) => findByPk(...a),
    findOne: (...a: any[]) => findOne(...a)
  }
}));
jest.mock("../whatsappOfficialApi", () => ({
  sendOfficialTemplate: (...a: any[]) => sendOfficialTemplate(...a)
}));
jest.mock("../../MessageServices/CreateMessageService", () => ({
  __esModule: true,
  default: (...a: any[]) => createMessage(...a)
}));
jest.mock("../../TemplateServices/BuscarCorpoDoTemplateService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));
jest.mock("../DispatchOfficialIntegration", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(undefined)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { warn: (...a: any[]) => warn(...a), info: jest.fn(), error: jest.fn() }
}));
jest.mock("@sentry/node", () => ({ captureException: jest.fn() }));

import SendTemplateMessageOfficial from "../SendTemplateMessageOfficial";

const ticket = (whatsappId: number | null, update = jest.fn().mockResolvedValue(undefined)) =>
  ({
    id: 112766,
    companyId: 1,
    whatsappId,
    contact: { number: "559293171028" },
    update
  } as any);

const conexao36 = { id: 36, channel: "official", status: "CONNECTED" };

describe("SendTemplateMessageOfficial — ticket sem conexão", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    sendOfficialTemplate.mockResolvedValue("wamid.1");
  });

  it("com whatsappId usa a conexão do ticket, sem procurar outra", async () => {
    findByPk.mockResolvedValue(conexao36);
    await SendTemplateMessageOfficial({ ticket: ticket(36), templateName: "t", languageCode: "pt_BR" });
    expect(findByPk).toHaveBeenCalledWith(36);
    expect(findOne).not.toHaveBeenCalled();
    expect(sendOfficialTemplate.mock.calls[0][0].whatsapp).toBe(conexao36);
  });

  it("sem whatsappId sai pela conexão oficial conectada da empresa e vincula o ticket", async () => {
    findOne.mockResolvedValue(conexao36);
    const t = ticket(null);
    await SendTemplateMessageOfficial({ ticket: t, templateName: "t", languageCode: "pt_BR" });
    expect(findByPk).not.toHaveBeenCalled();
    expect(findOne.mock.calls[0][0].where).toEqual({ companyId: 1, channel: "official", status: "CONNECTED" });
    expect(t.update).toHaveBeenCalledWith({ whatsappId: 36 });
    expect(sendOfficialTemplate.mock.calls[0][0].whatsapp).toBe(conexao36);
    expect(createMessage).toHaveBeenCalled();
  });

  it("se o vínculo falhar (contato já tem ticket nessa conexão), o template sai mesmo assim", async () => {
    findOne.mockResolvedValue(conexao36);
    const update = jest.fn().mockRejectedValueOnce(new Error("contactid_companyid_unique"));
    await SendTemplateMessageOfficial({ ticket: ticket(null, update), templateName: "t", languageCode: "pt_BR" });
    expect(sendOfficialTemplate).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("sem nenhuma conexão oficial conectada, falha como antes", async () => {
    findOne.mockResolvedValue(null);
    await expect(
      SendTemplateMessageOfficial({ ticket: ticket(null), templateName: "t", languageCode: "pt_BR" })
    ).rejects.toMatchObject({ message: "ERR_SENDING_WAPP_MSG" });
    expect(sendOfficialTemplate).not.toHaveBeenCalled();
  });
});
