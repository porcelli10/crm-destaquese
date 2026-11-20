jest.mock("../../../models/Setting", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/KanbanReminderEvent", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../AvisarLembreteKanbanService", () => ({
  __esModule: true,
  montarAvisoDoLembrete: jest.fn()
}));
jest.mock("../LembreteDeCardsService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import AvisoPendenteDoLembreteService from "../AvisoPendenteDoLembreteService";
import Setting from "../../../models/Setting";
import KanbanReminderEvent from "../../../models/KanbanReminderEvent";
import { montarAvisoDoLembrete } from "../AvisarLembreteKanbanService";
import AvisosDeCardsDaEmpresaService from "../LembreteDeCardsService";

const mock = (fn: any) => fn as jest.Mock;

// 2026-09-21 é segunda; 2026-09-19 é sábado (mesma âncora do spec da recorrência).
const segunda = (hhmm: string) => Date.parse(`2026-09-21T${hhmm}:00-03:00`);
const sabado = (hhmm: string) => Date.parse(`2026-09-19T${hhmm}:00-03:00`);

const comSettings = (valores: Record<string, string>) =>
  mock(Setting.findAll).mockResolvedValue(
    Object.entries(valores).map(([key, value]) => ({ key, value }))
  );

const pedir = (agora: number) =>
  AvisoPendenteDoLembreteService({ userId: 10, companyId: 21, agora });

beforeEach(() => {
  jest.clearAllMocks();
  mock(KanbanReminderEvent.findAll).mockResolvedValue([]);
  mock(montarAvisoDoLembrete).mockResolvedValue({
    payload: { tipo: "lembreteKanban", central: true, itens: [{ coluna: "Orçamento" }] },
    resumo: { itens: [{ coluna: "Orçamento" }] }
  });
  mock(AvisosDeCardsDaEmpresaService).mockResolvedValue(new Map());
});

describe("AvisoPendenteDoLembreteService", () => {
  it("lembrete desligado: nada, e nem olha os eventos", async () => {
    comSettings({ lembreteKanbanAtivo: "disabled" });
    expect(await pedir(segunda("18:00"))).toBeNull();
    expect(KanbanReminderEvent.findAll).not.toHaveBeenCalled();
  });

  it("antes do horário de hoje: nada (quem abre às 8h não vê o aviso de ontem)", async () => {
    comSettings({ lembreteKanbanAtivo: "enabled", lembreteKanbanHorario: "17:00" });
    expect(await pedir(segunda("08:00"))).toBeNull();
    expect(KanbanReminderEvent.findAll).not.toHaveBeenCalled();
  });

  it("dia que não é de lembrete (sábado no padrão seg–sex): nada", async () => {
    comSettings({ lembreteKanbanAtivo: "enabled" });
    expect(await pedir(sabado("18:00"))).toBeNull();
  });

  it("depois do horário e sem ter visto: devolve o resumo, sem o 'já estava'", async () => {
    comSettings({ lembreteKanbanAtivo: "enabled", lembreteKanbanUltimoEnvio: "2026-09-21T20:00:00.000Z" });
    const agora = segunda("17:20");
    const aviso = await pedir(agora);
    expect(aviso).toEqual({ tipo: "lembreteKanban", central: true, itens: [{ coluna: "Orçamento" }] });
    expect(mock(montarAvisoDoLembrete).mock.calls[0][0]).toMatchObject({
      companyId: 21,
      ultimoBruto: null,
      agora
    });
    // os eventos são os da pessoa, desde o horário de hoje (com 1 min de folga)
    const { where } = mock(KanbanReminderEvent.findAll).mock.calls[0][0];
    expect(where.companyId).toBe(21);
    expect(where.userId).toBe(10);
    const desde = Object.getOwnPropertySymbols(where.createdAt).map(s => where.createdAt[s])[0];
    expect(new Date(desde).getTime()).toBe(agora - 21 * 60000);
  });

  it("já viu hoje: nada, e não consulta os cards", async () => {
    comSettings({ lembreteKanbanAtivo: "enabled" });
    mock(KanbanReminderEvent.findAll).mockResolvedValue([
      { type: "shown", createdAt: new Date(segunda("17:01")) }
    ]);
    expect(await pedir(segunda("17:20"))).toBeNull();
    expect(montarAvisoDoLembrete).not.toHaveBeenCalled();
  });

  it("sem coluna parada: nada (o texto genérico não aparece para quem chega depois)", async () => {
    comSettings({ lembreteKanbanAtivo: "enabled" });
    mock(montarAvisoDoLembrete).mockResolvedValue({
      payload: { tipo: "lembreteKanban", central: true, mensagem: "texto" },
      resumo: null
    });
    expect(await pedir(segunda("17:20"))).toBeNull();
  });

  it("modo em cards: devolve o aviso DA PESSOA, ou nada se ela não tem card", async () => {
    comSettings({
      lembreteKanbanAtivo: "enabled",
      lembreteKanbanCards: "enabled",
      lembreteKanbanDiasParado: "10",
      lembreteKanbanColunasIgnoradas: "[40]"
    });
    const meu = { tipo: "lembreteKanban", modo: "cards", cards: [{ ticketId: 5 }] };
    mock(AvisosDeCardsDaEmpresaService).mockResolvedValue(
      new Map<number, any>([[10, meu], [11, { outro: true }]])
    );
    const agora = segunda("17:20");

    expect(await pedir(agora)).toBe(meu);
    expect(AvisosDeCardsDaEmpresaService).toHaveBeenCalledWith({
      companyId: 21,
      limiarBruto: "10",
      ignoradasBruto: "[40]",
      agora
    });
    expect(montarAvisoDoLembrete).not.toHaveBeenCalled();

    mock(AvisosDeCardsDaEmpresaService).mockResolvedValue(
      new Map<number, any>([[11, { outro: true }]])
    );
    expect(await pedir(agora)).toBeNull();
  });
});
