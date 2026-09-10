jest.mock("../../../models/Contact", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));
jest.mock("../../../models/Message", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

import IdsDaBuscaDeAtendimentos from "../IdsDaBuscaDeAtendimentos";
import Contact from "../../../models/Contact";
import Message from "../../../models/Message";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 9;

beforeEach(() => {
  jest.clearAllMocks();
  mock(Contact.findAll).mockResolvedValue([{ id: 101 }, { id: 102 }]);
  mock(Message.findAll).mockResolvedValue([{ ticketId: 9001 }]);
});

describe("os dois conjuntos voltam SEPARADOS", () => {
  it("contatos de um lado, atendimentos por corpo do outro", async () => {
    /*
     * Separados porque quem chama ordena o contato na FRENTE: juntando, o
     * atendimento que só casou no corpo entraria misturado, e é o que soterrava
     * o contato procurado — 222 casamentos por corpo contra 64 por nome no mesmo
     * teste de produção.
     */
    const r = await IdsDaBuscaDeAtendimentos({
      companyId: EMPRESA,
      termo: "maria"
    });

    expect(r.contactIds).toEqual([101, 102]);
    expect(r.ticketIds).toEqual([9001]);
  });

  it("as duas consultas são escopadas pela EMPRESA", async () => {
    // Sem isso a busca de uma empresa acharia contato e conversa de outra.
    await IdsDaBuscaDeAtendimentos({ companyId: EMPRESA, termo: "maria" });

    expect(mock(Contact.findAll).mock.calls[0][0].where.companyId).toBe(EMPRESA);
    expect(mock(Message.findAll).mock.calls[0][0].where.companyId).toBe(EMPRESA);
  });

  it("as duas rodam em paralelo, e trazem só a coluna que interessa", async () => {
    await IdsDaBuscaDeAtendimentos({ companyId: EMPRESA, termo: "maria" });

    expect(mock(Contact.findAll).mock.calls[0][0].attributes).toEqual(["id"]);
    expect(mock(Message.findAll).mock.calls[0][0].attributes).toEqual([
      "ticketId"
    ]);
  });
});

describe("o corpo é agrupado por atendimento", () => {
  it("group por ticketId, e o mais recente primeiro", async () => {
    // Sem o group, um atendimento com cinco mensagens casando devolveria cinco
    // ids iguais e comeria o teto.
    const chamada = () => mock(Message.findAll).mock.calls[0][0];

    await IdsDaBuscaDeAtendimentos({ companyId: EMPRESA, termo: "maria" });

    expect(chamada().group).toEqual(["ticketId"]);
    expect(chamada().order[0][1]).toBe("DESC");
  });

  it("avisa quando cortou — a busca por corpo é PARCIAL", async () => {
    /*
     * Buscar "ok" casaria centenas de milhares de mensagens. O teto pega os
     * atendimentos com atividade mais recente, que é a ordem em que a tela
     * mostra de qualquer forma, e diz que cortou em vez de fingir completude.
     */
    mock(Message.findAll).mockResolvedValue(
      Array.from({ length: 500 }, (_, i) => ({ ticketId: i + 1 }))
    );

    const r = await IdsDaBuscaDeAtendimentos({
      companyId: EMPRESA,
      termo: "ok"
    });

    expect(r.corpoCortado).toBe(true);
    expect(r.ticketIds).toHaveLength(500);
  });

  it("abaixo do teto, não diz que cortou", async () => {
    const r = await IdsDaBuscaDeAtendimentos({
      companyId: EMPRESA,
      termo: "maria"
    });

    expect(r.corpoCortado).toBe(false);
  });
});

describe("termo que não é busca", () => {
  it("não toca no banco", async () => {
    const r = await IdsDaBuscaDeAtendimentos({
      companyId: EMPRESA,
      termo: "   "
    });

    expect(r).toEqual({ contactIds: [], ticketIds: [], corpoCortado: false });
    expect(Contact.findAll).not.toHaveBeenCalled();
    expect(Message.findAll).not.toHaveBeenCalled();
  });
});
