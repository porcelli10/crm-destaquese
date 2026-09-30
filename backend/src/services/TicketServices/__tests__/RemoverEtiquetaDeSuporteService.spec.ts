jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { update: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { destroy: jest.fn(), findOne: jest.fn(), create: jest.fn() }
}));
jest.mock("../../../models/TicketEvent", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../EmitTicketUpdate", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));

import Tag from "../../../models/Tag";
import Ticket from "../../../models/Ticket";
import TicketTag from "../../../models/TicketTag";
import TicketEvent from "../../../models/TicketEvent";
import EmitTicketUpdate from "../EmitTicketUpdate";
import RegistrarEventoDoTicketService from "../../TicketEventServices/RegistrarEventoDoTicketService";
import RemoverEtiquetaDeSuporteService from "../RemoverEtiquetaDeSuporteService";

const mock = (fn: any) => fn as jest.Mock;

const TICKET = 77;
const EMPRESA = 9;

/** Funil com as três colunas que aparecem nos casos reais. */
const COLUNAS = [
  { id: 10, name: "Agendado", kanban: 1, pipelineId: 6 },
  { id: 65, name: "Suporte", kanban: 1, pipelineId: 6 },
  { id: 88, name: "Fechado", kanban: 1, pipelineId: 6 }
];

beforeEach(() => {
  jest.clearAllMocks();
  mock(TicketTag.destroy).mockResolvedValue(1);
  // Padrão: o card ficou sem etapa nenhuma e não há linha do tempo. Cada teste
  // que quer restauração diz isso explicitamente.
  mock(TicketTag.findOne).mockResolvedValue(null);
  mock(TicketEvent.findAll).mockResolvedValue([]);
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
      mock(TicketTag.findOne).mockResolvedValue(null);
      mock(TicketEvent.findAll).mockResolvedValue([]);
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

  describe("card que ficaria em 'Em aberto'", () => {
    it("volta para a etapa de onde tinha ido ao Suporte", async () => {
      /*
       * Caso Daniel (ticket 115025, 23/09/2026): agendou, foi transferido para
       * o Suporte — o que apagou "Agendado" — e o aceite do atendimento tirava
       * a última etiqueta, deixando o card sem etapa nenhuma.
       */
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: 10, toTagId: 65 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.restaurada).toEqual({ id: 10, name: "Agendado" });
      expect(mock(TicketTag.create)).toHaveBeenCalledWith({
        ticketId: TICKET,
        tagId: 10
      });
      // O card volta para o funil da etapa, senão some do quadro.
      expect(mock(Ticket.update)).toHaveBeenCalledWith(
        { pipelineId: 6 },
        { where: { id: TICKET }, silent: true }
      );
      // E a devolução aparece na linha do tempo, marcada como automática.
      const evento = mock(RegistrarEventoDoTicketService).mock.calls[0][0];
      expect(evento.type).toBe("column_changed");
      expect(evento.payload).toMatchObject({
        fromTagId: 65,
        toTagId: 10,
        toTagName: "Agendado",
        restauradaDoSuporte: true
      });
    });

    it("pega a ENTRADA no Suporte, não a movimentação mais recente", async () => {
      /*
       * A linha do tempo vem do mais novo para o mais velho e pode ter
       * movimentações depois da entrada. Olhar só a primeira devolveria a
       * coluna errada — ou a própria Suporte.
       */
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: 88, toTagId: 10 } },
        { payload: { fromTagId: 10, toTagId: 65 } },
        { payload: { fromTagId: null, toTagId: 88 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.restaurada?.id).toBe(10);
    });

    it("card que ainda tem outra etapa não é tocado", async () => {
      // Só o card VAZIO é o problema; quem tem etapa já está no lugar certo.
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketTag.findOne).mockResolvedValue({ tagId: 88 });
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: 10, toTagId: 65 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.restaurada).toBeNull();
      expect(TicketTag.create).not.toHaveBeenCalled();
      expect(RegistrarEventoDoTicketService).not.toHaveBeenCalled();
    });

    it("sem linha do tempo, fica como era antes", async () => {
      /*
       * Card movido antes de 21/08/2026 não tem `column_changed`: não há de
       * onde tirar a etapa, e inventar uma seria pior que a raia padrão.
       */
      mock(Tag.findAll).mockResolvedValue(COLUNAS);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.removida).toBe(true);
      expect(r.restaurada).toBeNull();
      expect(TicketTag.create).not.toHaveBeenCalled();
    });

    it("etapa que saiu do funil não volta do passado", async () => {
      // Coluna apagada (ou desmarcada como kanban) não existe mais para o
      // quadro; regravá-la deixaria o card com uma etiqueta que ninguém vê.
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: 999, toTagId: 65 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.restaurada).toBeNull();
      expect(TicketTag.create).not.toHaveBeenCalled();
    });

    it("veio da raia padrão: não restaura nada", async () => {
      // `fromTagId` nulo é o card que estava em "Em aberto" ANTES do Suporte —
      // voltar para lá é exatamente o que já acontece sem este código.
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: null, toTagId: 65 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.restaurada).toBeNull();
    });

    it("falhar ao restaurar não impede a saída do Suporte", async () => {
      /*
       * A etiqueta já foi removida quando isto roda. Um erro aqui não pode
       * desfazer o aceite nem estourar para quem clicou.
       */
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockRejectedValue(new Error("banco fora"));

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.removida).toBe(true);
      expect(r.restaurada).toBeNull();
      expect(EmitTicketUpdate).toHaveBeenCalledWith(TICKET, EMPRESA);
    });
  });

  describe("aceite (manterSeFicarSemEtapa) — 2026-09-30", () => {
    it("sem etapa para onde voltar, o card FICA no Suporte", async () => {
      // Caso mais comum: o lead foi de "Em aberto" direto para o Suporte
      // (fromTagId nulo). Assumir não pode jogá-lo de volta em "Em aberto".
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: null, toTagId: 65 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA,
        manterSeFicarSemEtapa: true
      });

      expect(r).toEqual({ removida: false, restaurada: null, mantida: true });
      expect(TicketTag.destroy).not.toHaveBeenCalled();
      expect(EmitTicketUpdate).not.toHaveBeenCalled();
    });

    it("com etapa anterior, sai do Suporte e volta para ela", async () => {
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketEvent.findAll).mockResolvedValue([
        { payload: { fromTagId: 10, toTagId: 65 } }
      ]);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA,
        manterSeFicarSemEtapa: true
      });

      expect(r.removida).toBe(true);
      expect(r.restaurada).toEqual({ id: 10, name: "Agendado" });
    });

    it("com outra etapa além do Suporte, só tira o Suporte", async () => {
      mock(Tag.findAll).mockResolvedValue(COLUNAS);
      mock(TicketTag.findOne).mockResolvedValue({ tagId: 88 });

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA,
        manterSeFicarSemEtapa: true
      });

      expect(r.removida).toBe(true);
      expect(r.restaurada).toBeNull();
      expect(TicketTag.create).not.toHaveBeenCalled();
    });

    it("devolver/finalizar (sem a bandeira) segue tirando mesmo sem etapa", async () => {
      mock(Tag.findAll).mockResolvedValue(COLUNAS);

      const r = await RemoverEtiquetaDeSuporteService({
        ticketId: TICKET,
        companyId: EMPRESA
      });

      expect(r.removida).toBe(true);
      expect(TicketTag.destroy).toHaveBeenCalled();
    });
  });
});
