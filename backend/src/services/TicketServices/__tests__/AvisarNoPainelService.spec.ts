/*
 * O aviso de painel disparado por uma automação do Kanban.
 *
 * Dois testes aqui não são zelo, são o motivo de o arquivo existir:
 *
 * 1. **O `companyId` no WHERE da busca de usuários.** O payload leva o NOME DO
 *    CONTATO. Um id de outra empresa colado na automação mandaria o nome do
 *    cliente de um assinante para a tela de outro — e ninguém veria isso
 *    acontecer, porque não há erro nem tela que mostre.
 * 2. **Emitir na sala `user-<id>`, e não no canal da empresa.** Mandar para
 *    todos e esconder na tela entregaria o mesmo nome ao navegador de quem não
 *    é destinatário: a tela esconde, a rede não.
 */
jest.mock("../../../libs/socket", () => ({
  __esModule: true,
  getIO: jest.fn()
}));
jest.mock("../../../models/Ticket", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));
jest.mock("../../../models/User", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Contact", () => ({ __esModule: true, default: {} }));
jest.mock("../../../models/Whatsapp", () => ({ __esModule: true, default: {} }));

import { Op } from "sequelize";
import AvisarNoPainelService from "../AvisarNoPainelService";
import { getIO } from "../../../libs/socket";
import Ticket from "../../../models/Ticket";
import User from "../../../models/User";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 21;

/** Captura o par (sala, evento, payload) — é no payload que mora a diferença. */
const montarIO = () => {
  const enviados: any[] = [];
  const emit = jest.fn((evento: string, payload: any) => {
    enviados[enviados.length - 1].evento = evento;
    enviados[enviados.length - 1].payload = payload;
  });
  const to = jest.fn((sala: string) => {
    enviados.push({ sala, evento: null, payload: null });
    return { emit };
  });
  mock(getIO).mockReturnValue({ to });
  return { enviados, to };
};

const ticketPadrao = {
  id: 42,
  uuid: "uuid-42",
  contact: { id: 7, name: "João" },
  whatsapp: { id: 33, name: "Varejo" }
};

beforeEach(() => {
  mock(Ticket.findOne).mockResolvedValue(ticketPadrao);
  mock(User.findAll).mockResolvedValue([{ id: 52 }, { id: 54 }]);
});

describe("AvisarNoPainelService", () => {
  it("avisa cada escolhido na sala dele, com o evento próprio", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52, 54],
      coluna: "Varejo",
      automacao: "Varejo"
    });

    expect(enviados).toHaveLength(2);
    expect(enviados.map(e => e.sala)).toEqual(["user-52", "user-54"]);
    expect(enviados[0].evento).toBe(`company-${EMPRESA}-ticketNotice`);
    expect(enviados[0].payload).toMatchObject({
      ticketId: 42,
      uuid: "uuid-42",
      contactName: "João",
      connectionName: "Varejo",
      coluna: "Varejo",
      automacao: "Varejo",
      mensagem: null
    });
  });

  /*
   * O teste que protege o dado de um assinante do CRM contra o outro.
   *
   * Não basta o serviço "filtrar depois": a conferência tem de estar na
   * CONSULTA, senão um dia alguém a remove por parecer redundante.
   */
  it("procura os usuários com o companyId no WHERE", async () => {
    montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52]
    });

    const where = mock(User.findAll).mock.calls[0][0].where;
    expect(where.companyId).toBe(EMPRESA);
  });

  it("não avisa ninguém quando os ids são de outra empresa", async () => {
    const { enviados } = montarIO();
    mock(User.findAll).mockResolvedValue([]); // nenhum pertence à empresa

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [999]
    });

    expect(enviados).toHaveLength(0);
  });

  /* Ninguém é avisado do clique que acabou de dar. */
  it("pula quem moveu o card", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52, 54],
      actionUserId: 52
    });

    expect(enviados.map(e => e.sala)).toEqual(["user-54"]);
  });

  it("avisa todo mundo quando não se sabe quem moveu (API externa, job)", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52, 54],
      actionUserId: null
    });

    expect(enviados).toHaveLength(2);
  });

  it("o texto da automação vai no payload; vazio vira null, não string vazia", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52],
      mensagem: "  Cliente de varejo, responder em 5 min  "
    });
    expect(enviados[0].payload.mensagem).toBe(
      "Cliente de varejo, responder em 5 min"
    );

    const segundo = montarIO();
    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52],
      mensagem: "   "
    });
    // Null e não "": a tela decide o padrão olhando se HÁ texto, e uma string
    // vazia passaria pelo `||` e deixaria o título em branco.
    expect(segundo.enviados[0].payload.mensagem).toBeNull();
  });

  it("descarta id repetido e id que não é número", async () => {
    montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52, 52, "54", "abc" as any, 0, -3]
    });

    const pedidos = mock(User.findAll).mock.calls[0][0].where.id;
    // A chave do `Op.in` é um Symbol: `Object.values` não a enxerga, e a
    // asserção passaria a testar nada.
    expect(pedidos[Op.in]).toEqual([52, 54]);
  });

  it("lista vazia não consulta usuário nem emite nada", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: []
    });

    expect(User.findAll).not.toHaveBeenCalled();
    expect(enviados).toHaveLength(0);
  });

  it("ticket que não existe na empresa não emite nada", async () => {
    const { enviados } = montarIO();
    mock(Ticket.findOne).mockResolvedValue(null);

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52]
    });

    expect(enviados).toHaveLength(0);
  });

  /*
   * NUNCA lança. Ele roda no meio da fila de ações da automação, entre mandar
   * um template e mover o card: um erro ao AVISAR não pode derrubar a ação
   * seguinte nem desfazer o que já aconteceu.
   */
  it("não lança quando o socket não está de pé (script de linha de comando)", async () => {
    mock(getIO).mockImplementation(() => {
      throw new Error("Socket IO not initialized");
    });

    await expect(
      AvisarNoPainelService({
        ticketId: 42,
        companyId: EMPRESA,
        userIds: [52]
      })
    ).resolves.toBeUndefined();
  });

  it("não lança quando o banco falha", async () => {
    montarIO();
    mock(User.findAll).mockRejectedValue(new Error("banco fora"));

    await expect(
      AvisarNoPainelService({
        ticketId: 42,
        companyId: EMPRESA,
        userIds: [52]
      })
    ).resolves.toBeUndefined();
  });

  /*
   * O alerta no meio da tela (2026-09-25).
   *
   * A tela escolhe o formato pelo payload, então o que estes dois travam é a
   * ausência: sem `central: false` explícito, a faixa e o diálogo passariam a
   * depender de `undefined` — e qualquer aviso antigo viraria um diálogo que
   * exige fechar no dia em que alguém trocasse o `if`.
   */
  it("o padrão é a faixa: `central` sai false, não indefinido", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52]
    });

    expect(enviados[0].payload.central).toBe(false);
    expect(enviados[0].payload.prazo).toBeNull();
  });

  it("leva `central` e o prazo quando a automação pede o diálogo", async () => {
    const { enviados } = montarIO();

    await AvisarNoPainelService({
      ticketId: 42,
      companyId: EMPRESA,
      userIds: [52],
      central: true,
      prazo: "2 horas"
    });

    expect(enviados[0].payload).toMatchObject({
      central: true,
      prazo: "2 horas"
    });
  });
});
