jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { destroy: jest.fn() }
}));
jest.mock("../EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));

import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import EmitTicketUpdate from "../EmitTicketUpdate";
import RemoverEtiquetaDeSuporteService from "../RemoverEtiquetaDeSuporteService";

const mock = (fn: any) => fn as jest.Mock;

const TICKET = 77;
const EMPRESA = 9;

beforeEach(() => {
  jest.clearAllMocks();
  mock(TicketTag.destroy).mockResolvedValue(1);
});

describe("RemoverEtiquetaDeSuporteService", () => {
  it("remove a etiqueta de Suporte e avisa a tela", async () => {
    mock(Tag.findAll).mockResolvedValue([
      { id: 10, name: "Agendado" },
      { id: 65, name: "Suporte" }
    ]);

    const r = await RemoverEtiquetaDeSuporteService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r.removida).toBe(true);
    expect(mock(TicketTag.destroy)).toHaveBeenCalledWith({
      where: { ticketId: TICKET, tagId: 65 }
    });
    expect(EmitTicketUpdate).toHaveBeenCalledWith(TICKET, EMPRESA);
  });

  it("NÃO encosta nas outras etiquetas", async () => {
    /*
     * As outras colunas do Kanban são etapas do funil ("Agendado", "Serviço
     * finalizado"). Apagá-las ao devolver o atendimento jogaria fora onde o
     * lead estava — que é justamente o que aquelas colunas guardam.
     */
    mock(Tag.findAll).mockResolvedValue([
      { id: 10, name: "Agendado" },
      { id: 65, name: "Suporte" },
      { id: 88, name: "Fechado" }
    ]);

    await RemoverEtiquetaDeSuporteService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    const { where } = mock(TicketTag.destroy).mock.calls[0][0];
    expect(where.tagId).toBe(65);
  });

  it("acha a etiqueta do mesmo jeito que a ABA acha", async () => {
    /*
     * A aba `Suporte` (TicketsManagerTabs, no frontend) procura pelo nome em
     * minúsculas e sem espaços nas pontas. Uma regra diferente aqui faria a
     * aba mostrar o ticket e o Retornar não conseguir tirá-lo de lá.
     */
    for (const nome of ["SUPORTE", " Suporte ", "suporte"]) {
      jest.clearAllMocks();
      mock(TicketTag.destroy).mockResolvedValue(1);
      mock(Tag.findAll).mockResolvedValue([{ id: 65, name: nome }]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.removida).toBe(true);
    }
  });

  it("empresa sem a etiqueta não quebra nem emite", async () => {
    // Sem a etiqueta a aba Suporte nem existe: não há o que tirar.
    mock(Tag.findAll).mockResolvedValue([{ id: 10, name: "Agendado" }]);

    const r = await RemoverEtiquetaDeSuporteService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r.removida).toBe(false);
    expect(TicketTag.destroy).not.toHaveBeenCalled();
    expect(EmitTicketUpdate).not.toHaveBeenCalled();
  });

  it("ticket que não estava em Suporte não gera aviso na tela", async () => {
    /*
     * Um emit por devolução de ticket que nunca esteve na fila é trabalho para
     * todo mundo que estiver com a tela aberta, para nada.
     */
    mock(Tag.findAll).mockResolvedValue([{ id: 65, name: "Suporte" }]);
    mock(TicketTag.destroy).mockResolvedValue(0);

    const r = await RemoverEtiquetaDeSuporteService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(r.removida).toBe(false);
    expect(EmitTicketUpdate).not.toHaveBeenCalled();
  });

  it("procura as etiquetas só da empresa do ticket", async () => {
    mock(Tag.findAll).mockResolvedValue([]);

    await RemoverEtiquetaDeSuporteService({
      ticketId: TICKET,
      companyId: EMPRESA
    });

    expect(mock(Tag.findAll)).toHaveBeenCalledWith({
      where: { companyId: EMPRESA }
    });
  });
});
