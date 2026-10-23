/* Aviso de queda de conexão no grupo do time (2026-10-23): só se continuar caída 5 min. */
const whatsappFindByPk = jest.fn();
const settingFindOne = jest.fn();
const enviar = jest.fn();

jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: { findByPk: (...a: any[]) => whatsappFindByPk(...a) } }));
jest.mock("../../../models/Company", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findOne: (...a: any[]) => settingFindOne(...a) } }));
jest.mock("../../UazapiServices/uazapiApi", () => ({ sendText: (...a: any[]) => enviar(...a) }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import { conexaoCaiu, conexaoVoltou, ESPERA_QUEDA_MS, textoQueda } from "../AvisarQuedaDeConexaoService";

const flush = () => new Promise((r) => jest.requireActual("timers").setImmediate(r));

describe("AvisarQuedaDeConexaoService", () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    settingFindOne.mockImplementation(async ({ where }: any) =>
      where.key === "alertaConexaoGrupoJid" ? { value: "123@g.us" } : { value: "9" }
    );
  });
  afterEach(() => jest.useRealTimers());

  it("continua caída depois de 5 min → avisa o grupo uma vez", async () => {
    whatsappFindByPk.mockImplementation(async (id: number) =>
      id === 9 ? { id: 9, uazapiToken: "tk" } : { id, status: "DISCONNECTED", name: "Loja", channel: "uazapi", companyId: 50, company: { name: "Cliente X" } }
    );
    conexaoCaiu(70, "uazapi avisou desconexão");
    conexaoCaiu(70, "de novo");
    jest.advanceTimersByTime(ESPERA_QUEDA_MS);
    await flush(); await flush(); await flush();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][1]).toBe("123@g.us");
    conexaoVoltou(70);
  });

  it("voltou antes dos 5 min → não avisa", async () => {
    conexaoCaiu(71, "x");
    conexaoVoltou(71);
    jest.advanceTimersByTime(ESPERA_QUEDA_MS);
    await flush();
    expect(enviar).not.toHaveBeenCalled();
  });

  it("texto", () => {
    expect(textoQueda("Cliente X", "Loja", "official", "Meta: PARTNER_REMOVED")).toContain("Conexão caiu — Cliente X");
  });
});
