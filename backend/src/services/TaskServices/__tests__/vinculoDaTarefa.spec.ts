/*
 * O vínculo da tarefa: por ticket (conversa/card) ou por contato (aba
 * Tarefas). O que importa aqui é o `companyId` NA BUSCA — um id de outro
 * cliente do CRM não pode pendurar a tarefa, com o nome do contato dele, na
 * lista desta empresa.
 */
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

import { resolverVinculo } from "../vinculoDaTarefa";
import Ticket from "../../../models/Ticket";
import Contact from "../../../models/Contact";

const mock = (fn: any) => fn as jest.Mock;

beforeEach(() => jest.clearAllMocks());

describe("resolverVinculo", () => {
  it("por ticket: procura na empresa e o contato vem do ticket", async () => {
    mock(Ticket.findOne).mockResolvedValue({ id: 42, contactId: 7 });
    const r = await resolverVinculo(9, "42");
    expect(r).toEqual({ ticketId: 42, contactId: 7 });
    expect(mock(Ticket.findOne).mock.calls[0][0].where).toEqual({
      id: 42,
      companyId: 9
    });
  });

  it("ticket de outra empresa é 404", async () => {
    mock(Ticket.findOne).mockResolvedValue(null);
    const e = await resolverVinculo(9, 42).catch(err => err);
    expect(e.statusCode).toBe(404);
  });

  it("por contato: confere a empresa e pega o atendimento MAIS RECENTE", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 7 });
    mock(Ticket.findOne).mockResolvedValue({ id: 99 });
    const r = await resolverVinculo(9, undefined, 7);
    expect(r).toEqual({ ticketId: 99, contactId: 7 });
    expect(mock(Contact.findOne).mock.calls[0][0].where).toEqual({
      id: 7,
      companyId: 9
    });
    const busca = mock(Ticket.findOne).mock.calls[0][0];
    expect(busca.where).toEqual({ contactId: 7, companyId: 9 });
    expect(busca.order).toEqual([["updatedAt", "DESC"]]);
  });

  it("contato sem atendimento fica só com o contato", async () => {
    mock(Contact.findOne).mockResolvedValue({ id: 7 });
    mock(Ticket.findOne).mockResolvedValue(null);
    expect(await resolverVinculo(9, undefined, 7)).toEqual({
      ticketId: null,
      contactId: 7
    });
  });

  it("contato de outra empresa é 404", async () => {
    mock(Contact.findOne).mockResolvedValue(null);
    const e = await resolverVinculo(9, undefined, 7).catch(err => err);
    expect(e.statusCode).toBe(404);
  });

  it("null desamarra; undefined não mexe", async () => {
    expect(await resolverVinculo(9, null, null)).toEqual({
      ticketId: null,
      contactId: null
    });
    expect(await resolverVinculo(9, undefined, null)).toEqual({
      ticketId: null,
      contactId: null
    });
    expect(await resolverVinculo(9)).toBeUndefined();
    expect(Ticket.findOne).not.toHaveBeenCalled();
  });
});
