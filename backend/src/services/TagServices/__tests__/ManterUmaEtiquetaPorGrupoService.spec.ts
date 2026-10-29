jest.mock("../../../models/Setting", () => ({ __esModule: true, default: { findOne: jest.fn() } }));
jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findAll: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findAll: jest.fn(), destroy: jest.fn() } }));
jest.mock("../../../utils/logger", () => ({ logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() } }));

import ManterUmaEtiquetaPorGrupo, {
  grupoDaEtiqueta,
  lerGruposExclusivos,
  etiquetasParaTirar
} from "../ManterUmaEtiquetaPorGrupoService";
import Setting from "../../../models/Setting";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";

const m = (x: unknown) => x as unknown as jest.Mock;

/*
 * Uma etiqueta por GRUPO (RC Tech, 29/10): FLUXO é estado — o passo novo
 * substitui o anterior. Só onde a empresa ligou, só nos grupos que ela listou,
 * só etiqueta comum, e sem nunca lançar.
 */
const ETIQUETAS = [
  { id: 1, name: "FLUXO | Ag. Envio" },
  { id: 2, name: "FLUXO | Apare. Enviado" },
  { id: 3, name: "ASSUNTO | Reparo" },
  { id: 4, name: "ASSUNTO | Programa de Troca" },
  { id: 5, name: "RESULTADO | Sem Retorno" },
  { id: 6, name: "IA Pausada" }
];

describe("regras puras", () => {
  it("grupo é o que vem antes do primeiro ' | ', sem maiúscula nem espaço", () => {
    expect(grupoDaEtiqueta("FLUXO | Ag. Envio")).toBe("fluxo");
    expect(grupoDaEtiqueta("  Fluxo  |x")).toBe("fluxo");
    expect(grupoDaEtiqueta("IA Pausada")).toBeNull();
    expect(grupoDaEtiqueta("| sem grupo")).toBeNull();
    expect(grupoDaEtiqueta("FLUXO |")).toBeNull();
    expect([...lerGruposExclusivos(" FLUXO, resultado ;MODALIDADE ")]).toEqual(["fluxo", "resultado", "modalidade"]);
    expect(lerGruposExclusivos(null).size).toBe(0);
  });

  it("a que entrou substitui a do mesmo grupo; grupo fora da lista acumula", () => {
    const grupos = lerGruposExclusivos("FLUXO,RESULTADO");
    expect(etiquetasParaTirar([ETIQUETAS[1]], ETIQUETAS, grupos)).toEqual([1]);
    expect(etiquetasParaTirar([ETIQUETAS[3]], ETIQUETAS, grupos)).toEqual([]);
  });

  it("duas do mesmo grupo de uma vez: a ÚLTIMA vence", () => {
    const grupos = lerGruposExclusivos("FLUXO");
    expect(etiquetasParaTirar([ETIQUETAS[0], ETIQUETAS[1]], ETIQUETAS, grupos)).toEqual([1]);
  });
});

describe("ManterUmaEtiquetaPorGrupo", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    m(TicketTag.findAll).mockResolvedValue(ETIQUETAS.map(t => ({ tagId: t.id })));
    m(Tag.findAll).mockResolvedValue(ETIQUETAS);
    m(TicketTag.destroy).mockResolvedValue(1);
  });

  it("empresa sem a Setting: não toca em nada (nem lê o atendimento)", async () => {
    m(Setting.findOne).mockResolvedValue(null);
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [2] })).resolves.toEqual([]);
    expect(TicketTag.findAll).not.toHaveBeenCalled();
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("ligada: tira a anterior do grupo e devolve os ids tirados", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "FLUXO,RESULTADO,MODALIDADE" });
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [2] })).resolves.toEqual([1]);
    expect(m(TicketTag.destroy).mock.calls[0][0].where.ticketId).toBe(9);
    // só etiqueta comum da empresa entra na conta
    expect(m(Tag.findAll).mock.calls[0][0].where).toMatchObject({ companyId: 52, kanban: 0 });
  });

  it("etiqueta sem grupo ou de grupo não exclusivo: nada sai", async () => {
    m(Setting.findOne).mockResolvedValue({ value: "FLUXO" });
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [6, 4] })).resolves.toEqual([]);
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("nunca lança, e ignora chamada vazia", async () => {
    m(Setting.findOne).mockRejectedValue(new Error("banco fora"));
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [2] })).resolves.toEqual([]);
    await expect(ManterUmaEtiquetaPorGrupo({ ticketId: 9, companyId: 52, adicionadas: [] })).resolves.toEqual([]);
  });
});
