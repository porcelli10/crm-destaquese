jest.mock("../../../models/Tag", () => ({
  __esModule: true,
  default: { findAll: jest.fn() }
}));

jest.mock("../../../models/TicketTag", () => ({
  __esModule: true,
  default: { create: jest.fn(), count: jest.fn(), destroy: jest.fn() }
}));

jest.mock("../../../models/TicketReferral", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));

jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { count: jest.fn() }
}));

import MarcarLeadOrganicoService, {
  TirarEtiquetaOrganico
} from "../MarcarLeadOrganicoService";
import Tag from "../../../models/Tag";
import TicketTag from "../../../models/TicketTag";
import TicketReferral from "../../../models/TicketReferral";
import TicketOrigin from "../../../models/TicketOrigin";

const comEtiqueta = (nome = "Orgânico") =>
  (Tag.findAll as jest.Mock).mockResolvedValue([
    { id: 7, name: "IPHONE" },
    { id: 139, name: nome }
  ]);

const semOrigem = () => {
  (TicketReferral.count as jest.Mock).mockResolvedValue(0);
  (TicketOrigin.count as jest.Mock).mockResolvedValue(0);
};

describe("MarcarLeadOrganicoService", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (TicketTag.create as jest.Mock).mockResolvedValue({});
    (TicketTag.count as jest.Mock).mockResolvedValue(0);
    (TicketTag.destroy as jest.Mock).mockResolvedValue(0);
  });

  it("etiqueta o atendimento que nasceu sem origem nenhuma", async () => {
    comEtiqueta();
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(true);

    expect(TicketTag.create).toHaveBeenCalledWith({ ticketId: 50, tagId: 139 });
  });

  /*
   * A regra escolhida pelo Fabio: orgânico é quem não passou por mídia paga
   * NENHUMA. O lead do Google vem por marcador e não pode virar orgânico —
   * senão a etiqueta deixa de separar o que ela existe para separar.
   */
  it("NÃO etiqueta quem veio de anúncio da Meta", async () => {
    comEtiqueta();
    (TicketReferral.count as jest.Mock).mockResolvedValue(1);
    (TicketOrigin.count as jest.Mock).mockResolvedValue(0);

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  it("NÃO etiqueta quem veio de marcador de campanha (Google)", async () => {
    comEtiqueta();
    (TicketReferral.count as jest.Mock).mockResolvedValue(0);
    (TicketOrigin.count as jest.Mock).mockResolvedValue(1);

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  /*
   * O opt-in: a empresa liga o recurso criando a etiqueta. Sem isto um deploy
   * espalharia uma etiqueta nova por 20 empresas que não pediram nada.
   */
  it("não faz nada, e NÃO cria a etiqueta, onde ela não existe", async () => {
    (Tag.findAll as jest.Mock).mockResolvedValue([{ id: 7, name: "IPHONE" }]);
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
    expect(TicketTag.create).not.toHaveBeenCalled();
    // e não consulta origem à toa
    expect(TicketReferral.count).not.toHaveBeenCalled();
  });

  it("acha a etiqueta ignorando maiúscula e espaço nas pontas", async () => {
    comEtiqueta("  ORGÂNICO ");
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(true);
  });

  /*
   * Acento CONTA — mesma régua do modelo de pipeline do Kanban: "Organico" e
   * "Orgânico" são etiquetas diferentes na tela, e casá-las faria o serviço
   * escrever numa etiqueta que o admin não quis.
   */
  it("NÃO casa a etiqueta sem acento", async () => {
    comEtiqueta("Organico");
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
  });

  /*
   * Sem a bandeira, isto rodaria em toda mensagem recebida — duas consultas por
   * mensagem para o mesmo resultado, já que a origem chega junto da primeira.
   */
  it("não faz nada quando o atendimento não nasceu agora", async () => {
    comEtiqueta();
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, false)).resolves.toBe(false);
    expect(Tag.findAll).not.toHaveBeenCalled();
  });

  /*
   * A regressão que a verificação em produção pegou: com `ignoreDuplicates` a
   * linha entrava DE NOVO, porque `TicketTags` não tem índice único — só duas
   * FKs. A conferência tem de ser explícita.
   */
  it("não etiqueta de novo quando a etiqueta já está no atendimento", async () => {
    comEtiqueta();
    semOrigem();
    (TicketTag.count as jest.Mock).mockResolvedValue(1);

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  it("nunca lança quando o banco falha", async () => {
    (Tag.findAll as jest.Mock).mockRejectedValue(new Error("banco fora"));

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
  });

  it("ignora chamada sem ticket ou sem empresa", async () => {
    await expect(MarcarLeadOrganicoService(0, 9, true)).resolves.toBe(false);
    await expect(MarcarLeadOrganicoService(50, 0, true)).resolves.toBe(false);
    expect(Tag.findAll).not.toHaveBeenCalled();
  });
});

describe("TirarEtiquetaOrganico", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (TicketTag.destroy as jest.Mock).mockResolvedValue(1);
  });

  /*
   * Os 2% em que o cliente manda o link marcado na segunda mensagem. Sem isto o
   * card ficaria com "Orgânico" e "Google - <campanha>" ao mesmo tempo.
   */
  it("remove a etiqueta dos atendimentos que ganharam origem", async () => {
    comEtiqueta();

    await TirarEtiquetaOrganico([50, 51], 9);

    expect(TicketTag.destroy).toHaveBeenCalledWith({
      where: { ticketId: { [Symbol.for("in")]: [50, 51] }, tagId: 139 }
    });
  });

  it("não faz nada com lista vazia", async () => {
    comEtiqueta();
    await TirarEtiquetaOrganico([], 9);
    expect(TicketTag.destroy).not.toHaveBeenCalled();
  });

  it("nunca lança", async () => {
    (Tag.findAll as jest.Mock).mockRejectedValue(new Error("banco fora"));
    await expect(TirarEtiquetaOrganico([50], 9)).resolves.toBeUndefined();
  });
});
