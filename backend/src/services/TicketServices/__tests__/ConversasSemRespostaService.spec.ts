jest.mock("../../../database", () => ({ __esModule: true, default: { query: jest.fn() } }));
jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/AutomationWebhook", () => ({ __esModule: true, default: { count: jest.fn() } }));

import sequelize from "../../../database";
import Setting from "../../../models/Setting";
import AutomationWebhook from "../../../models/AutomationWebhook";
import ConversasSemRespostaService, { esquecerConversasSemResposta } from "../ConversasSemRespostaService";
import {
  avisoLigado,
  minutosDoAviso,
  motivoSemResposta,
  repetirDoAviso,
  usuarioRecebe
} from "../../../helpers/avisoSemResposta";

const query = (sequelize as any).query as jest.Mock;
const findAll = (Setting as any).findAll as jest.Mock;
const count = (AutomationWebhook as any).count as jest.Mock;

const AGORA = Date.parse("2026-12-03T15:00:00Z");
const ha = (min: number) => new Date(AGORA - min * 60000);

describe("helpers do aviso sem resposta", () => {
  it("só liga com enabled", () => {
    expect(avisoLigado("enabled")).toBe(true);
    expect(avisoLigado(undefined)).toBe(false);
    expect(avisoLigado("true")).toBe(false);
  });

  it("prazo e repetição caem no padrão com lixo", () => {
    expect(minutosDoAviso(undefined)).toBe(5);
    expect(minutosDoAviso("15")).toBe(15);
    expect(minutosDoAviso("0")).toBe(5);
    expect(minutosDoAviso("999")).toBe(5);
    expect(repetirDoAviso("0")).toBe(0);
    expect(repetirDoAviso("abc")).toBe(5);
  });

  it("motivo: aceito, suporte, IA pausada, empresa sem agente; com o agente = null", () => {
    const base = { status: "pending", suporte: false, iaPausada: false, empresaSemAgente: false };
    expect(motivoSemResposta({ ...base, status: "open" })).toBe("equipe");
    expect(motivoSemResposta({ ...base, suporte: true })).toBe("suporte");
    expect(motivoSemResposta({ ...base, iaPausada: true })).toBe("ia_pausada");
    expect(motivoSemResposta({ ...base, empresaSemAgente: true })).toBe("sem_agente");
    expect(motivoSemResposta(base)).toBeNull();
    expect(motivoSemResposta({ ...base, status: "closed", suporte: true })).toBeNull();
  });

  it("dono recebe só a dele; sem dono, todos", () => {
    expect(usuarioRecebe(7, 7)).toBe(true);
    expect(usuarioRecebe(7, 8)).toBe(false);
    expect(usuarioRecebe(null, 8)).toBe(true);
  });
});

describe("ConversasSemRespostaService", () => {
  beforeEach(() => {
    jest.resetAllMocks();
    esquecerConversasSemResposta(9);
  });

  const ligado = () =>
    findAll.mockResolvedValue([
      { key: "avisoSemResposta", value: "enabled" },
      { key: "avisoSemRespostaMinutos", value: "10" }
    ]);

  it("desligado não consulta conversas", async () => {
    findAll.mockResolvedValue([]);
    const r = await ConversasSemRespostaService(9, 1, AGORA);
    expect(r.ativo).toBe(false);
    expect(r.conversas).toEqual([]);
    expect(query).not.toHaveBeenCalled();
  });

  it("filtra por dono, descarta só confirmação e usa a empresa na consulta", async () => {
    ligado();
    count.mockResolvedValue(1);
    query
      .mockResolvedValueOnce([
        { id: 1, uuid: "a", status: "open", userId: 1, lastMessage: "quanto fica?", contato: "Ana", numero: "551", suporte: false, iaPausada: false, desde: ha(30) },
        { id: 2, uuid: "b", status: "open", userId: 2, lastMessage: "oi", contato: "Bia", numero: "552", suporte: false, iaPausada: false, desde: ha(30) },
        { id: 3, uuid: "c", status: "pending", userId: null, lastMessage: "ok", contato: "Caio", numero: "553", suporte: true, iaPausada: false, desde: ha(20) },
        { id: 4, uuid: "d", status: "pending", userId: null, lastMessage: "e aí?", contato: "Duda", numero: "554", suporte: false, iaPausada: true, desde: ha(15) },
        { id: 5, uuid: "e", status: "pending", userId: null, lastMessage: "?", contato: "Eva", numero: "555", suporte: false, iaPausada: false, desde: ha(15) }
      ])
      .mockResolvedValueOnce([
        { ticketId: 1, body: "quanto fica?", mediaType: "conversation", createdAt: ha(30) },
        { ticketId: 2, body: "oi", mediaType: "conversation", createdAt: ha(30) },
        { ticketId: 3, body: "ok obrigado", mediaType: "conversation", createdAt: ha(20) },
        { ticketId: 4, body: "", mediaType: "audio", createdAt: ha(15) },
        { ticketId: 5, body: "alô", mediaType: "conversation", createdAt: ha(15) }
      ]);

    const r = await ConversasSemRespostaService(9, 1, AGORA);
    expect(r.prazoMinutos).toBe(10);
    // 2 é de outro dono, 3 é só agradecimento, 5 está com o agente (empresa tem agente).
    expect(r.conversas.map(c => c.ticketId)).toEqual([1, 4]);
    expect(r.conversas.map(c => c.motivo)).toEqual(["equipe", "ia_pausada"]);

    const [sql, opts] = query.mock.calls[0];
    expect(sql).toContain(`t."companyId" = :companyId`);
    expect(sql).toContain(`m."companyId" = :companyId`);
    expect(sql).not.toMatch(/'\s*::/);
    expect(opts.replacements.companyId).toBe(9);
    expect(opts.replacements.semAgente).toBe(false);
    expect(opts.replacements.corte).toEqual(ha(10));
  });

  it("empresa sem agente: a fila inteira conta", async () => {
    ligado();
    count.mockResolvedValue(0);
    query
      .mockResolvedValueOnce([
        { id: 5, uuid: "e", status: "pending", userId: null, lastMessage: "alô", contato: "Eva", numero: "555", suporte: false, iaPausada: false, desde: ha(15) }
      ])
      .mockResolvedValueOnce([{ ticketId: 5, body: "alô", mediaType: "conversation", createdAt: ha(15) }]);
    const r = await ConversasSemRespostaService(9, 3, AGORA);
    expect(r.conversas.map(c => c.motivo)).toEqual(["sem_agente"]);
    expect(query.mock.calls[0][1].replacements.semAgente).toBe(true);
  });

  it("guarda a lista da empresa por 20 s", async () => {
    ligado();
    count.mockResolvedValue(1);
    query.mockResolvedValue([]);
    await ConversasSemRespostaService(9, 1, AGORA);
    await ConversasSemRespostaService(9, 2, AGORA + 5000);
    expect(findAll).toHaveBeenCalledTimes(1);
    await ConversasSemRespostaService(9, 2, AGORA + 25000);
    expect(findAll).toHaveBeenCalledTimes(2);
  });
});
