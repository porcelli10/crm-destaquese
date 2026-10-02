/*
 * `/encerrar` no painel: devolve o contato ao agente de IA sem mandar nada ao
 * cliente — só com o recurso ligado na empresa.
 */
jest.mock("../../SettingServices/ListSettingsServiceOne", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../ControlarAgenteDeIaService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../utils/logger", () => ({
  __esModule: true,
  logger: { info: jest.fn(), warn: jest.fn() }
}));

import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import ControlarAgenteDeIaService from "../ControlarAgenteDeIaService";
import ComandoEncerrarService, {
  CHAVE_COMANDO_ENCERRAR,
  ehComandoEncerrar
} from "../ComandoEncerrarService";

const setting = ListSettingsServiceOne as jest.Mock;
const controlar = ControlarAgenteDeIaService as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  setting.mockResolvedValue({ value: "enabled" });
  controlar.mockResolvedValue({ despachado: true });
});

describe("ehComandoEncerrar", () => {
  it("reconhece o comando, com caixa e espaços diferentes", () => {
    expect(ehComandoEncerrar("/encerrar")).toBe(true);
    expect(ehComandoEncerrar("  /ENCERRAR \n")).toBe(true);
  });

  it("ignora a assinatura que o painel antepõe", () => {
    expect(ehComandoEncerrar("*Ana Paula:*\n/encerrar")).toBe(true);
  });

  it("qualquer outro texto junto é mensagem para o cliente", () => {
    expect(ehComandoEncerrar("/encerrar amanhã")).toBe(false);
    expect(ehComandoEncerrar("vou /encerrar")).toBe(false);
    expect(ehComandoEncerrar("encerrar")).toBe(false);
    expect(ehComandoEncerrar(undefined)).toBe(false);
    expect(ehComandoEncerrar(["/encerrar"])).toBe(false);
  });
});

describe("ComandoEncerrarService", () => {
  it("ligado: intercepta e retoma o agente do ticket", async () => {
    const r = await ComandoEncerrarService(10, 3, "*Ana:*\n/encerrar");
    expect(r).toEqual({ interceptado: true, despachado: true, motivo: undefined });
    expect(setting).toHaveBeenCalledWith({ companyId: 3, key: CHAVE_COMANDO_ENCERRAR });
    expect(controlar).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 10, companyId: 3, acao: "retomar" })
    );
  });

  it("desligado (ou sem configuração): não intercepta", async () => {
    setting.mockResolvedValue({ value: "disabled" });
    expect((await ComandoEncerrarService(10, 3, "/encerrar")).interceptado).toBe(false);
    setting.mockResolvedValue(null);
    expect((await ComandoEncerrarService(10, 3, "/encerrar")).interceptado).toBe(false);
    expect(controlar).not.toHaveBeenCalled();
  });

  it("texto comum nem consulta a configuração", async () => {
    const r = await ComandoEncerrarService(10, 3, "bom dia!");
    expect(r.interceptado).toBe(false);
    expect(setting).not.toHaveBeenCalled();
  });

  it("retomada falhou: ainda intercepta (não manda /encerrar ao cliente) e diz o motivo", async () => {
    controlar.mockResolvedValue({ despachado: false, motivo: "nenhum agente configurado nesta conexão" });
    const r = await ComandoEncerrarService(10, 3, "/encerrar");
    expect(r).toEqual({
      interceptado: true,
      despachado: false,
      motivo: "nenhum agente configurado nesta conexão"
    });
  });

  it("erro lendo a configuração: segue o caminho normal", async () => {
    setting.mockRejectedValue(new Error("db fora"));
    const r = await ComandoEncerrarService(10, 3, "/encerrar");
    expect(r.interceptado).toBe(false);
    expect(controlar).not.toHaveBeenCalled();
  });
});
