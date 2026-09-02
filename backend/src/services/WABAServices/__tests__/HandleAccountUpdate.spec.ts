jest.mock("../../../models/Whatsapp", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../libs/socket", () => ({ getIO: jest.fn() }));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import HandleAccountUpdate, { statusDoEvento } from "../HandleAccountUpdate";
import Whatsapp from "../../../models/Whatsapp";
import { getIO } from "../../../libs/socket";

const mock = (fn: any) => fn as jest.Mock;

const conexao = (extra: any = {}) =>
  ({
    id: 33,
    name: "Varejo",
    companyId: 21,
    officialWabaId: "WABA1",
    officialPhoneNumberId: "PN1",
    status: "CONNECTED",
    update: jest.fn(),
    ...extra
  } as any);

const emit = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mock(getIO).mockReturnValue({ to: () => ({ emit }) });
});

describe("statusDoEvento", () => {
  it("offboard derruba a conexao", () => {
    expect(statusDoEvento("ACCOUNT_OFFBOARDED")).toBe("DISCONNECTED");
  });

  it("reconexao devolve a conexao", () => {
    expect(statusDoEvento("ACCOUNT_RECONNECTED")).toBe("CONNECTED");
  });

  it("evento desconhecido NAO mexe no status", () => {
    /*
     * A Meta acrescenta evento novo sem avisar. Derrubar uma conexao viva por
     * causa de um nome que ainda nao conhecemos e o inverso do que este
     * handler existe para fazer.
     */
    expect(statusDoEvento("PARTNER_ADDED")).toBeNull();
    expect(statusDoEvento("ACCOUNT_VIOLATION")).toBeNull();
    expect(statusDoEvento(undefined)).toBeNull();
    expect(statusDoEvento(null)).toBeNull();
  });
});

describe("HandleAccountUpdate", () => {
  it("marca DISCONNECTED no offboard e avisa a tela", async () => {
    const c = conexao();
    mock(Whatsapp.findAll).mockResolvedValue([c]);

    await HandleAccountUpdate("WABA1", { event: "ACCOUNT_OFFBOARDED" });

    expect(c.update).toHaveBeenCalledWith({ status: "DISCONNECTED" });
    expect(emit).toHaveBeenCalled();
  });

  it("devolve CONNECTED quando a Meta reconecta sozinha", async () => {
    const c = conexao({ status: "DISCONNECTED" });
    mock(Whatsapp.findAll).mockResolvedValue([c]);

    await HandleAccountUpdate("WABA1", { event: "ACCOUNT_RECONNECTED" });

    expect(c.update).toHaveBeenCalledWith({ status: "CONNECTED" });
  });

  it("evento nao tratado nao grava nada", async () => {
    const c = conexao();
    mock(Whatsapp.findAll).mockResolvedValue([c]);

    await HandleAccountUpdate("WABA1", { event: "PARTNER_ADDED" });

    expect(c.update).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it("cai para a WABA inteira quando o numero nao acha ninguem", async () => {
    /*
     * Perder o evento e pior do que alcancar as duas conexoes da mesma WABA:
     * conexao marcada como desconectada se conserta com um clique, enquanto um
     * offboard nao notado so aparece quando o lojista reclama.
     */
    const c = conexao();
    mock(Whatsapp.findAll)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([c]);

    await HandleAccountUpdate("WABA1", {
      event: "ACCOUNT_OFFBOARDED",
      phone_number: "+55 62 4108-1100"
    });

    expect(mock(Whatsapp.findAll)).toHaveBeenCalledTimes(2);
    expect(c.update).toHaveBeenCalledWith({ status: "DISCONNECTED" });
  });

  it("sem conexao no CRM nao explode", async () => {
    mock(Whatsapp.findAll).mockResolvedValue([]);

    await expect(
      HandleAccountUpdate("WABA_DESCONHECIDA", { event: "ACCOUNT_OFFBOARDED" })
    ).resolves.toBeUndefined();
  });

  it("socket fora do ar nao desfaz a gravacao", async () => {
    /*
     * Script de linha de comando nao tem getIO() inicializado. Um erro ao
     * AVISAR nao pode desfazer o que ja foi gravado.
     */
    const c = conexao();
    mock(Whatsapp.findAll).mockResolvedValue([c]);
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    await HandleAccountUpdate("WABA1", { event: "ACCOUNT_OFFBOARDED" });

    expect(c.update).toHaveBeenCalledWith({ status: "DISCONNECTED" });
  });
});
