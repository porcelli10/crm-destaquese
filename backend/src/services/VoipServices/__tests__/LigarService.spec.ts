/*
 * Ligar pelo CRM. Os testes que justificam o arquivo:
 *
 * 1. A empresa entra na BUSCA do ticket e do usuário.
 * 2. A linha nasce ANTES do provedor, e a recusa fica registrada.
 * 3. Duplo clique não faz o celular tocar duas vezes.
 * 4. Só o que o provedor aceitou vira evento (é dele que o relatório conta).
 * 5. Provedor fora do catálogo não liga — é o estado de hoje, até a Digital
 *    Vox ser plugada.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Call", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/VoipIntegration", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../VoipIntegrationService", () => ({
  credencialDe: jest.fn(() => ({ clientId: "id", clientSecret: "s" })),
  modoDe: (i: any) => (i.dialMode === "api" ? "api" : "softphone")
}));
jest.mock("../provedorDeVoz", () => ({ provedor: jest.fn() }));
jest.mock("../emitirLigacao", () => ({ emitirLigacao: jest.fn() }));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import LigarService from "../LigarService";
import Ticket from "../../../models/Ticket";
import User from "../../../models/User";
import Call from "../../../models/Call";
import VoipIntegration from "../../../models/VoipIntegration";
import { provedor } from "../provedorDeVoz";
import RegistrarEventoDoTicketService from "../../TicketEventServices/RegistrarEventoDoTicketService";

const mock = (fn: any) => fn as jest.Mock;

let linha: any;
let ligar: jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  ligar = jest.fn().mockResolvedValue({ externalId: "abc-123" });
  mock(provedor).mockReturnValue({ nome: "teste", ligar });
  mock(VoipIntegration.findOne).mockResolvedValue({
    active: true,
    record: true,
    provider: "teste",
    dialMode: "api"
  });
  mock(User.findOne).mockResolvedValue({ id: 7, name: "Ana", voipPhone: "5511912345678" });
  mock(Ticket.findOne).mockResolvedValue({
    id: 42,
    isGroup: false,
    contact: { id: 9, name: "Carlos", number: "5511915656962" }
  });
  mock(Call.findOne).mockResolvedValue(null);
  linha = { id: 100, update: jest.fn() };
  mock(Call.create).mockResolvedValue(linha);
});

const chamar = () => LigarService({ companyId: 21, ticketId: 42, userId: 7 });

describe("LigarService", () => {
  it("liga do celular do atendente para o cliente e registra o evento", async () => {
    const r = await chamar();

    expect(r).toEqual({ ok: true, callId: 100 });
    expect(ligar).toHaveBeenCalledWith(expect.anything(), {
      origem: "5511912345678",
      destino: "5511915656962",
      gravar: true
    });
    expect(linha.update).toHaveBeenCalledWith({ externalId: "abc-123", status: "chamando" });
    expect(RegistrarEventoDoTicketService).toHaveBeenCalledWith(
      expect.objectContaining({ type: "call_placed", userId: 7, ticketId: 42 })
    );
  });

  it("a empresa entra na busca do ticket e do usuário", async () => {
    await chamar();
    expect(mock(Ticket.findOne).mock.calls[0][0].where).toEqual({ id: 42, companyId: 21 });
    expect(mock(User.findOne).mock.calls[0][0].where).toEqual({ id: 7, companyId: 21 });
  });

  it("sem conta conectada não chama ninguém", async () => {
    mock(VoipIntegration.findOne).mockResolvedValue(null);
    expect(await chamar()).toEqual({ ok: false, motivo: "sem_integracao" });
    expect(ligar).not.toHaveBeenCalled();
  });

  it("provedor fora do catálogo não liga", async () => {
    mock(provedor).mockReturnValue(null);
    expect(await chamar()).toEqual({ ok: false, motivo: "provedor_indisponivel" });
    expect(Call.create).not.toHaveBeenCalled();
  });

  it("atendente sem celular é recusado", async () => {
    mock(User.findOne).mockResolvedValue({ id: 7, voipPhone: null });
    expect((await chamar()).motivo).toBe("sem_celular");
  });

  it("contato do Instagram (IGSID) não é discável", async () => {
    mock(Ticket.findOne).mockResolvedValue({
      id: 42,
      isGroup: false,
      contact: { id: 9, number: "17841449794283839" }
    });
    expect((await chamar()).motivo).toBe("numero_invalido");
  });

  it("duplo clique não faz o celular tocar duas vezes", async () => {
    mock(Call.findOne).mockResolvedValue({ id: 99 });
    expect(await chamar()).toEqual({ ok: false, motivo: "em_andamento", callId: 99 });
    expect(ligar).not.toHaveBeenCalled();
  });

  it("recusa do provedor fica registrada e não vira evento", async () => {
    ligar.mockRejectedValue(new Error("Saldo insuficiente"));

    const r = await chamar();

    expect(r).toEqual({
      ok: false,
      motivo: "recusado_pelo_provedor",
      detalhe: "Saldo insuficiente",
      callId: 100
    });
    expect(linha.update).toHaveBeenCalledWith({
      status: "falhou",
      failureReason: "Saldo insuficiente"
    });
    expect(RegistrarEventoDoTicketService).not.toHaveBeenCalled();
  });

  describe("modo softphone (o PC disca pelo MicroSIP)", () => {
    beforeEach(() => {
      mock(VoipIntegration.findOne).mockResolvedValue({
        active: true,
        record: true,
        provider: "teste",
        dialMode: "softphone"
      });
    });

    it("não chama o provedor e devolve o número no formato de discagem", async () => {
      const r = await chamar();

      expect(ligar).not.toHaveBeenCalled();
      expect(r).toEqual({ ok: true, callId: 100, discar: "011915656962" });
      expect(linha.update).toHaveBeenCalledWith({ status: "chamando" });
      expect(RegistrarEventoDoTicketService).toHaveBeenCalledWith(
        expect.objectContaining({ type: "call_placed", userId: 7, ticketId: 42 })
      );
    });

    it("liga mesmo sem ramal/celular cadastrado no usuário", async () => {
      mock(User.findOne).mockResolvedValue({ id: 7, name: "Ana", voipPhone: null });

      const r = await chamar();

      expect(r.ok).toBe(true);
      expect(Call.create).toHaveBeenCalledWith(
        expect.objectContaining({ origin: "softphone", destination: "5511915656962" })
      );
    });
  });
});
