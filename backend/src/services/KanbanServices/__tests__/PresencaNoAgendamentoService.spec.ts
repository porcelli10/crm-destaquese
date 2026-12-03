jest.mock("../PresencaNoAgendamentoLeitura", () => ({
  cardsEmAgendamento: jest.fn(),
  presencasDosCards: jest.fn(),
  lerSetting: jest.fn(),
  presencaDosCards: jest.fn()
}));
jest.mock("../../TicketServices/SetTicketStageService", () => jest.fn());
jest.mock("../../TicketServices/AvisarNoPainelService", () => jest.fn());
jest.mock("../../TicketServices/EmitTicketUpdate", () => jest.fn());
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => jest.fn());
jest.mock("../../../models/Setting", () => ({ findAll: jest.fn(), findOrCreate: jest.fn() }));
jest.mock("../../../models/Tag", () => ({ findAll: jest.fn(), findOne: jest.fn() }));
jest.mock("../../../models/TicketCustomField", () => ({
  findAll: jest.fn(),
  findOne: jest.fn(),
  create: jest.fn()
}));
jest.mock("../../../models/User", () => ({ findAll: jest.fn() }));
jest.mock("../../../models/TicketEvent", () => ({}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
}));

import * as Leitura from "../PresencaNoAgendamentoLeitura";
import SetTicketStageService from "../../TicketServices/SetTicketStageService";
import AvisarNoPainelService from "../../TicketServices/AvisarNoPainelService";
import RegistrarEventoDoTicketService from "../../TicketEventServices/RegistrarEventoDoTicketService";
import Setting from "../../../models/Setting";
import Tag from "../../../models/Tag";
import TicketCustomField from "../../../models/TicketCustomField";
import AppError from "../../../errors/AppError";
import {
  VerificarPresencaNoAgendamento,
  registrarPresenca
} from "../PresencaNoAgendamentoService";

const agendado = { id: 10, name: "Agendado", papel: null, pipelineId: 1 };
const falta = { id: 11, name: "Não compareceu", papel: null, pipelineId: 1 };
// 14:00 no Brasil
const horario = new Date("2026-12-02T17:00:00Z");

const card = (extra: any = {}) => ({
  ticketId: 5,
  contactId: 7,
  userId: 3,
  companyId: 1,
  tag: agendado,
  entrouEm: new Date("2026-12-01T12:00:00Z"),
  textoDoHorario: "quarta, 02/12 às 14:00",
  campoGravadoEm: new Date("2026-12-01T12:00:00Z"),
  horario,
  ...extra
});

const configurar = ({ desde = "2026-12-01T00:00:00.000Z", presenca = false, aviso = null as any } = {}) => {
  (Setting.findAll as jest.Mock).mockResolvedValue([{ companyId: 1 }]);
  (Leitura.lerSetting as jest.Mock).mockImplementation(async (_c: number, key: string) =>
    key === "presencaAgendamentoDesde" ? desde : key === "presencaAgendamentoMinutos" ? "60" : null
  );
  (Leitura.cardsEmAgendamento as jest.Mock).mockResolvedValue([card()]);
  (Leitura.presencasDosCards as jest.Mock).mockResolvedValue(
    new Map(presenca ? [[5, { em: new Date(), por: "Ana", via: "botao" }]] : [])
  );
  (TicketCustomField.findAll as jest.Mock).mockResolvedValue(
    aviso ? [{ ticketId: 5, value: aviso }] : []
  );
  (TicketCustomField.findOne as jest.Mock).mockResolvedValue(null);
  (Tag.findAll as jest.Mock).mockResolvedValue([falta]);
};

beforeEach(() => jest.clearAllMocks());

describe("VerificarPresencaNoAgendamento", () => {
  it("coluna de destino escolhida: move para ela, não para a da regra automática", async () => {
    configurar();
    (Leitura.cardsEmAgendamento as jest.Mock).mockResolvedValue([card({ destinoId: 42 })]);
    (Tag.findOne as jest.Mock).mockResolvedValue({ id: 42, name: "Faltou", papel: null, pipelineId: 2 });
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T18:05:00Z"));
    expect(Tag.findOne).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 42, companyId: 1, kanban: 1 } })
    );
    expect(SetTicketStageService).toHaveBeenCalledWith(expect.objectContaining({ tagId: 42 }));
  });

  it("coluna de destino escolhida e apagada: não move para outra", async () => {
    configurar();
    (Leitura.cardsEmAgendamento as jest.Mock).mockResolvedValue([card({ destinoId: 42 })]);
    (Tag.findOne as jest.Mock).mockResolvedValue(null);
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T18:05:00Z"));
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });

  it("vencido sem presença: move para a coluna de falta e registra o motivo", async () => {
    configurar();
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T18:05:00Z"));
    expect(SetTicketStageService).toHaveBeenCalledWith(
      expect.objectContaining({ ticketId: 5, tagId: 11, companyId: 1, via: "automation" })
    );
    expect(RegistrarEventoDoTicketService).toHaveBeenCalledWith(
      expect.objectContaining({ type: "attendance_missed", payload: expect.objectContaining({ limite: "15:00" }) })
    );
  });

  it("30 min antes: avisa o dono, uma vez só por horário", async () => {
    configurar();
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T17:40:00Z"));
    expect(AvisarNoPainelService).toHaveBeenCalledWith(expect.objectContaining({ ticketId: 5, userIds: [3] }));
    expect(TicketCustomField.create).toHaveBeenCalled();
    expect(SetTicketStageService).not.toHaveBeenCalled();

    jest.clearAllMocks();
    configurar({ aviso: horario.toISOString() });
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T17:45:00Z"));
    expect(AvisarNoPainelService).not.toHaveBeenCalled();
  });

  it("com presença, não faz nada", async () => {
    configurar({ presenca: true });
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T19:00:00Z"));
    expect(SetTicketStageService).not.toHaveBeenCalled();
    expect(AvisarNoPainelService).not.toHaveBeenCalled();
  });

  it("o passivo (limite antes de ligar) fica quieto", async () => {
    configurar({ desde: "2026-12-02T18:30:00.000Z" });
    await VerificarPresencaNoAgendamento(new Date("2026-12-03T10:00:00Z"));
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });

  it("presença registrada no último segundo segura o movimento", async () => {
    configurar();
    (Leitura.presencasDosCards as jest.Mock)
      .mockResolvedValueOnce(new Map())
      .mockResolvedValueOnce(new Map([[5, { em: new Date(), por: "Ana", via: "botao" }]]));
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T18:05:00Z"));
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });

  it("sem coluna de falta no funil, não move", async () => {
    configurar();
    (Tag.findAll as jest.Mock).mockResolvedValue([]);
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T18:05:00Z"));
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });

  it("ligada sem data de ativação: grava agora e não move nada", async () => {
    configurar({ desde: null as any });
    (Setting.findOrCreate as jest.Mock).mockResolvedValue([{ update: jest.fn() }, true]);
    await VerificarPresencaNoAgendamento(new Date("2026-12-02T18:05:00Z"));
    expect(Setting.findOrCreate).toHaveBeenCalled();
    expect(SetTicketStageService).not.toHaveBeenCalled();
  });
});

describe("registrarPresenca", () => {
  it("recusa card fora da coluna de agendamento", async () => {
    (Leitura.cardsEmAgendamento as jest.Mock).mockResolvedValue([]);
    const erro = await registrarPresenca({ ticketId: 5, companyId: 1, userId: 3 }).catch(e => e);
    expect(erro).toBeInstanceOf(AppError);
    expect(erro.message).toBe("ERR_PRESENCA_FORA_DO_AGENDAMENTO");
  });

  it("grava o evento; a segunda vez devolve a primeira", async () => {
    (Leitura.cardsEmAgendamento as jest.Mock).mockResolvedValue([card()]);
    (Leitura.presencasDosCards as jest.Mock).mockResolvedValue(new Map());
    (RegistrarEventoDoTicketService as jest.Mock).mockResolvedValue({
      createdAt: new Date(),
      user: { name: "Ana" }
    });
    const p = await registrarPresenca({ ticketId: 5, companyId: 1, userId: 3 });
    expect(p.por).toBe("Ana");
    expect(RegistrarEventoDoTicketService).toHaveBeenCalledWith(
      expect.objectContaining({ type: "attendance_confirmed", userId: 3 })
    );

    jest.clearAllMocks();
    (Leitura.cardsEmAgendamento as jest.Mock).mockResolvedValue([card()]);
    (Leitura.presencasDosCards as jest.Mock).mockResolvedValue(
      new Map([[5, { em: new Date(), por: "Ana", via: "botao" }]])
    );
    await registrarPresenca({ ticketId: 5, companyId: 1, userId: 3 });
    expect(RegistrarEventoDoTicketService).not.toHaveBeenCalled();
  });
});
