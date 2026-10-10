/*
 * A SAÍDA da coluna que mantém o agente pausado.
 *
 * A trava (`Tags.manterAgentePausado`) fecha as três portas que retomam o
 * agente — devolver, finalizar e a ação "Retomar o agente de IA". Sair da
 * coluna é a única que sobra, e por isso ela é a peça que impede a trava de
 * virar armadilha: sem ela, um card esquecido numa coluna dessas ficaria com a
 * IA muda para sempre e ninguém ligaria o sintoma à coluna.
 */
// O serviço da O.S. ao agendar arrasta config/auth pelo import, que LANÇA sem
// JWT_SECRET — sem o mock a suíte nem carrega. Mesma razão dos outros mocks.
jest.mock("../../MetaAdsServices/SendTicketLeadConversionService", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../../ServiceOrderServices/CriarOsAoAgendarService", () => ({
  __esModule: true,
  default: jest.fn().mockResolvedValue(null)
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), update: jest.fn() }
}));
jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { findOne: jest.fn(), create: jest.fn(), destroy: jest.fn() }
}));
// Todos falam com o socket, e o socket puxa a configuração de JWT, que não
// existe no ambiente de teste.
jest.mock("../EmitTicketUpdate", () => ({ __esModule: true, default: jest.fn() }));
jest.mock("../NotificarSuporteService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../UpdateTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../TicketEventServices/RegistrarEventoDoTicketService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../MetaAdsServices/SendTicketConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../../GoogleAdsServices/SendTicketGoogleConversionService", () => ({
  __esModule: true,
  default: jest.fn()
}));
jest.mock("../AgenteTravadoPelaColunaService", () => ({
  __esModule: true,
  retomarAgenteAoSairDaColuna: jest.fn(async () => true)
}));
jest.mock("../../../utils/logger", () => ({
  logger: { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
}));

import SetTicketKanbanColumnService from "../SetTicketKanbanColumnService";
import { retomarAgenteAoSairDaColuna } from "../AgenteTravadoPelaColunaService";
import Ticket from "../../../models/Ticket";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";

const mock = (fn: any) => fn as jest.Mock;
const soltar = retomarAgenteAoSairDaColuna as unknown as jest.Mock;

const EMPRESA = 21;
const TICKET = 50976;
const NEGOCIACAO = 11;
const FECHADO = 12;

const colunas = () => [
  {
    id: NEGOCIACAO,
    name: "Negociação",
    pipelineId: 1,
    manterAgentePausado: true
  },
  { id: FECHADO, name: "Fechado", pipelineId: 1, manterAgentePausado: false }
];

/** Prepara o banco para um card que está em `de`. */
const prepara = (de: number | null) => {
  mock(Tag.findAll).mockResolvedValue(colunas());
  mock(TicketTag.findOne).mockImplementation(async ({ where }: any) => {
    // A primeira chamada procura a coluna ANTERIOR (entre as outras); a
    // segunda pergunta se o destino já estava lá.
    if (where?.tagId?.[Symbol.for("in")] || Array.isArray(where?.tagId)) {
      return de === null ? null : { ticketId: TICKET, tagId: de };
    }
    return where.tagId === de ? { ticketId: TICKET, tagId: de } : null;
  });
  mock(TicketTag.create).mockResolvedValue({});
  mock(TicketTag.destroy).mockResolvedValue(1);
  mock(Ticket.update).mockResolvedValue([1]);
  mock(Ticket.findOne).mockResolvedValue({
    id: TICKET,
    status: "open",
    companyId: EMPRESA
  });
};

/** O card estava em `de` e vai para `para`. */
const move = async (de: number | null, para: number) => {
  prepara(de);
  return SetTicketKanbanColumnService({
    ticketId: TICKET,
    tagId: para,
    companyId: EMPRESA
  });
};

beforeEach(() => jest.clearAllMocks());

describe("sair da coluna que mantém o agente pausado", () => {
  it("entrega as DUAS colunas à régua da saída, com o campo da trava", async () => {
    await move(NEGOCIACAO, FECHADO);

    expect(soltar).toHaveBeenCalledTimes(1);
    expect(soltar.mock.calls[0][0]).toMatchObject({
      ticketId: TICKET,
      companyId: EMPRESA,
      colunaAnterior: expect.objectContaining({
        name: "Negociação",
        manterAgentePausado: true
      }),
      colunaDestino: expect.objectContaining({ name: "Fechado" })
    });
  });

  it("é chamada DEPOIS de o vínculo novo estar gravado", async () => {
    /*
     * A ordem é o ponto: o `agent.resume` passa pela mesma guarda do
     * `DispatchAutomationWebhook`, que consulta a coluna ATUAL do card.
     * Disparado antes da gravação, ele veria a coluna travada e engoliria a
     * própria retomada.
     */
    const ordem: string[] = [];
    // Os mocks vêm DEPOIS do `prepara`, senão ele os sobrescreve.
    prepara(NEGOCIACAO);
    mock(TicketTag.create).mockImplementation(async () => {
      ordem.push("gravou");
      return {};
    });
    soltar.mockImplementation(async () => {
      ordem.push("soltou");
      return true;
    });

    await SetTicketKanbanColumnService({
      ticketId: TICKET,
      tagId: FECHADO,
      companyId: EMPRESA
    });

    expect(ordem).toEqual(["gravou", "soltou"]);
  });

  it("card que não estava em coluna nenhuma manda origem nula", async () => {
    await move(null, FECHADO);

    expect(soltar.mock.calls[0][0].colunaAnterior).toBeNull();
  });

  it("regravar a MESMA coluna não mexe no agente", async () => {
    // Soltar o card no lugar onde ele já está não é sair de coluna nenhuma —
    // e mandaria um `agent.resume` a cada arrastar sem efeito.
    mock(Tag.findAll).mockResolvedValue(colunas());
    mock(TicketTag.findOne).mockResolvedValue({
      ticketId: TICKET,
      tagId: NEGOCIACAO
    });
    mock(TicketTag.destroy).mockResolvedValue(0);
    mock(Ticket.update).mockResolvedValue([1]);

    const { moved } = await SetTicketKanbanColumnService({
      ticketId: TICKET,
      tagId: NEGOCIACAO,
      companyId: EMPRESA
    });

    expect(moved).toBe(false);
    expect(soltar).not.toHaveBeenCalled();
  });

  it("é disparada SEM await — falar com o agente não segura o arrastar do card", async () => {
    /*
     * O que protege o processo é o `try` de dentro do
     * `retomarAgenteAoSairDaColuna` (tem teste próprio): uma promessa
     * flutuante que rejeita derruba o Node. Aqui só se afirma que a troca de
     * coluna NÃO espera por ela — o retorno vem antes de a retomada terminar.
     */
    let liberar: () => void = () => undefined;
    prepara(NEGOCIACAO);
    soltar.mockImplementation(
      () =>
        new Promise<boolean>(resolve => {
          liberar = () => resolve(true);
        })
    );

    await expect(
      SetTicketKanbanColumnService({
        ticketId: TICKET,
        tagId: FECHADO,
        companyId: EMPRESA
      })
    ).resolves.toEqual({ moved: true });

    liberar();
  });
});
