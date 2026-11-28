jest.mock("../../../models/Tag", () => ({ __esModule: true, default: { findOne: jest.fn(), create: jest.fn() } }));
jest.mock("../../../models/TicketTag", () => ({ __esModule: true, default: { findOne: jest.fn(), create: jest.fn() } }));
jest.mock("../ManterUmaEtiquetaPorGrupoService", () => jest.fn());
jest.mock("../../TicketServices/EtiquetaQuePausaAgenteService", () => ({ reagirAEtiquetasDoAtendimento: jest.fn() }));
jest.mock("../../TicketServices/EmitTicketUpdate", () => jest.fn());
jest.mock("../../../utils/logger", () => ({ logger: { warn: jest.fn(), info: jest.fn() } }));

import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import ManterUmaEtiquetaPorGrupo from "../ManterUmaEtiquetaPorGrupoService";
import { reagirAEtiquetasDoAtendimento } from "../../TicketServices/EtiquetaQuePausaAgenteService";
import EmitTicketUpdate from "../../TicketServices/EmitTicketUpdate";
import EtiquetarAtendimentoService, { COR_PADRAO_DA_TAG } from "../EtiquetarAtendimentoService";

const tag = Tag as any;
const tt = TicketTag as any;
const grupo = ManterUmaEtiquetaPorGrupo as unknown as jest.Mock;
const reagir = reagirAEtiquetasDoAtendimento as jest.Mock;

beforeEach(() => {
  jest.resetAllMocks();
  grupo.mockResolvedValue([]);
});

describe("EtiquetarAtendimentoService", () => {
  it("cria a etiqueta que não existe (cor padrão, não é coluna) e põe no ticket", async () => {
    tag.findOne.mockResolvedValue(null);
    tag.create.mockResolvedValue({ id: 50 });
    tt.findOne.mockResolvedValue(null);

    const ok = await EtiquetarAtendimentoService({ ticketId: 9, companyId: 87, nome: " Pós Venda " });

    expect(ok).toBe(true);
    expect(tag.create).toHaveBeenCalledWith({ name: "Pós Venda", color: COR_PADRAO_DA_TAG, companyId: 87, kanban: 0 });
    expect(tt.create).toHaveBeenCalledWith({ ticketId: 9, tagId: 50 });
    expect(grupo).toHaveBeenCalledWith({ ticketId: 9, companyId: 87, adicionadas: [50] });
    expect(reagir).toHaveBeenCalledWith({ ticketId: 9, companyId: 87, adicionadas: [50], removidas: [] });
    expect(EmitTicketUpdate).toHaveBeenCalledWith(9, 87);
  });

  it("etiqueta que já existe e já está no ticket: não cria nem duplica", async () => {
    tag.findOne.mockResolvedValue({ id: 50 });
    tt.findOne.mockResolvedValue({ ticketId: 9, tagId: 50 });

    expect(await EtiquetarAtendimentoService({ ticketId: 9, companyId: 87, nome: "Pós Venda" })).toBe(true);
    expect(tag.create).not.toHaveBeenCalled();
    expect(tt.create).not.toHaveBeenCalled();
    expect(reagir).not.toHaveBeenCalled();
  });

  it("nome vazio ou sem ticket: não faz nada", async () => {
    expect(await EtiquetarAtendimentoService({ ticketId: 9, companyId: 87, nome: "  " })).toBe(false);
    expect(await EtiquetarAtendimentoService({ ticketId: 0, companyId: 87, nome: "Pós Venda" })).toBe(false);
    expect(tag.findOne).not.toHaveBeenCalled();
  });

  it("erro no banco não lança (a mensagem já saiu)", async () => {
    tag.findOne.mockRejectedValue(new Error("deadlock"));
    await expect(EtiquetarAtendimentoService({ ticketId: 9, companyId: 87, nome: "Pós Venda" })).resolves.toBe(false);
  });

  it("procura só etiqueta comum: a coluna de mesmo nome não é usada (28/11)", async () => {
    tag.findOne.mockResolvedValue(null);
    tag.create.mockResolvedValue({ id: 51 });
    tt.findOne.mockResolvedValue(null);
    await EtiquetarAtendimentoService({ ticketId: 9, companyId: 87, nome: "Vai sem agendar" });
    expect(tag.findOne).toHaveBeenCalledWith({ where: { name: "Vai sem agendar", companyId: 87, kanban: 0 } });
    expect(tag.create).toHaveBeenCalledWith(expect.objectContaining({ name: "Vai sem agendar", kanban: 0 }));
  });
});
