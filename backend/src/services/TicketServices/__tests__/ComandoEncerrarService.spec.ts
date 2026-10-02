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
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../RemoverEtiquetaDeSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../../models/Ticket", () => ({ __esModule: true, default: {} }));
jest.mock("../../../utils/logger", () => ({
  __esModule: true,
  logger: { info: jest.fn(), warn: jest.fn() }
}));

import ListSettingsServiceOne from "../../SettingServices/ListSettingsServiceOne";
import ControlarAgenteDeIaService from "../ControlarAgenteDeIaService";
import UpdateTicketService from "../UpdateTicketService";
import RemoverEtiquetaDeSuporteService from "../RemoverEtiquetaDeSuporteService";
import ComandoEncerrarService, {
  CHAVE_COMANDO_ENCERRAR,
  ehComandoEncerrar
} from "../ComandoEncerrarService";

const setting = ListSettingsServiceOne as jest.Mock;
const controlar = ControlarAgenteDeIaService as jest.Mock;
const atualizar = UpdateTicketService as jest.Mock;
const tirarSuporte = RemoverEtiquetaDeSuporteService as jest.Mock;

const ABERTO = { id: 10, status: "open" } as any;
const NA_FILA = { id: 10, status: "pending" } as any;

beforeEach(() => {
  jest.clearAllMocks();
  setting.mockResolvedValue({ value: "enabled" });
  controlar.mockResolvedValue({ despachado: true });
  atualizar.mockResolvedValue({ ticket: { status: "pending" } });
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
  it("atendimento em Equipe: devolve para a fila (FixIA) como o botão Devolver", async () => {
    const r = await ComandoEncerrarService(ABERTO, 3, 7, "*Ana:*\n/encerrar");
    expect(r).toEqual({ interceptado: true, despachado: true });
    expect(setting).toHaveBeenCalledWith({ companyId: 3, key: CHAVE_COMANDO_ENCERRAR });
    expect(atualizar).toHaveBeenCalledWith({
      ticketData: { status: "pending", userId: null },
      ticketId: 10,
      companyId: 3,
      actionUserId: "7"
    });
    // o ticket.returned do UpdateTicketService é que retoma o agente
    expect(controlar).not.toHaveBeenCalled();
  });

  it("devolução que não pegou: intercepta e avisa", async () => {
    atualizar.mockResolvedValue(undefined);
    const r = await ComandoEncerrarService(ABERTO, 3, 7, "/encerrar");
    expect(r.interceptado).toBe(true);
    expect(r.despachado).toBe(false);
    expect(r.motivo).toBeTruthy();
  });

  it("já na fila: tira de Suporte e retoma o agente direto", async () => {
    const r = await ComandoEncerrarService(NA_FILA, 3, 7, "/encerrar");
    expect(r).toEqual({ interceptado: true, despachado: true, motivo: undefined });
    expect(atualizar).not.toHaveBeenCalled();
    expect(tirarSuporte).toHaveBeenCalledWith({ ticketId: 10, companyId: 3 });
    expect(controlar).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 10, companyId: 3, acao: "retomar" })
    );
  });

  it("desligado (ou sem configuração): não intercepta", async () => {
    setting.mockResolvedValue({ value: "disabled" });
    expect((await ComandoEncerrarService(ABERTO, 3, 7, "/encerrar")).interceptado).toBe(false);
    setting.mockResolvedValue(null);
    expect((await ComandoEncerrarService(ABERTO, 3, 7, "/encerrar")).interceptado).toBe(false);
    expect(atualizar).not.toHaveBeenCalled();
    expect(controlar).not.toHaveBeenCalled();
  });

  it("texto comum nem consulta a configuração", async () => {
    const r = await ComandoEncerrarService(ABERTO, 3, 7, "bom dia!");
    expect(r.interceptado).toBe(false);
    expect(setting).not.toHaveBeenCalled();
  });

  it("retomada falhou: ainda intercepta (não manda /encerrar ao cliente) e diz o motivo", async () => {
    controlar.mockResolvedValue({ despachado: false, motivo: "nenhum agente configurado nesta conexão" });
    const r = await ComandoEncerrarService(NA_FILA, 3, 7, "/encerrar");
    expect(r).toEqual({
      interceptado: true,
      despachado: false,
      motivo: "nenhum agente configurado nesta conexão"
    });
  });

  it("erro lendo a configuração: segue o caminho normal", async () => {
    setting.mockRejectedValue(new Error("db fora"));
    const r = await ComandoEncerrarService(ABERTO, 3, 7, "/encerrar");
    expect(r.interceptado).toBe(false);
    expect(atualizar).not.toHaveBeenCalled();
  });
});
