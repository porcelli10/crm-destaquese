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

/*
 * O cache de sugestões é mockado, e não só por isolamento: ele puxa o
 * `SugerirMarcadoresService`, que importa o `sequelize` do projeto. Sem o mock
 * o arquivo não CARREGA no ambiente de teste — não é um teste que falha, é a
 * suíte que não abre.
 */
jest.mock("../cacheDeSugestoes", () => ({
  __esModule: true,
  marcadoresPendentes: jest.fn()
}));

import MarcarLeadOrganicoService, {
  TirarEtiquetaOrganico
} from "../MarcarLeadOrganicoService";
import { marcadoresPendentes } from "../cacheDeSugestoes";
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
    (marcadoresPendentes as jest.Mock).mockResolvedValue(new Set());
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

  // RC Tech (29/10): etiquetas em grupos — "ORIGEM | Orgânico" também liga.
  it("acha a etiqueta agrupada (\"ORIGEM | Orgânico\")", async () => {
    comEtiqueta("ORIGEM | Orgânico");
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(true);
    expect(TicketTag.create).toHaveBeenCalledWith({ ticketId: 50, tagId: 139 });
  });

  it("o nome exato vence o agrupado (quem já usava \"Orgânico\" segue nela)", async () => {
    (Tag.findAll as jest.Mock).mockResolvedValue([
      { id: 200, name: "ORIGEM | Orgânico" },
      { id: 139, name: "Orgânico" }
    ]);
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(true);
    expect(TicketTag.create).toHaveBeenCalledWith({ ticketId: 50, tagId: 139 });
  });

  it("NÃO casa nome que só CONTÉM orgânico", async () => {
    comEtiqueta("Orgânico Instagram");
    semOrigem();

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(false);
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

  /*
   * O defeito de 2026-09-01, e o motivo desta guarda existir.
   *
   * O lead chega com a frase da landing ("Olá, gostaria de um atendimento
   * especializado!", 52 contatos na empresa 9), ninguém confirmou a frase
   * ainda, então não há `TicketOrigins` — e isto lia como orgânico. Foram 64
   * etiquetas erradas entre 14/08 e 01/09.
   *
   * "Sem origem" e "sem regra cadastrada" não são a mesma coisa: a frase
   * pendente é INDECIDIDA, não orgânica.
   */
  const FRASE_PENDENTE = "ola, gostaria de um atendimento especializado!";

  it("NÃO etiqueta quando a frase ainda espera decisão em /lead-origins", async () => {
    comEtiqueta();
    semOrigem();
    (marcadoresPendentes as jest.Mock).mockResolvedValue(
      new Set([FRASE_PENDENTE])
    );

    await expect(
      MarcarLeadOrganicoService(
        50,
        9,
        true,
        "Olá, gostaria de um atendimento especializado!"
      )
    ).resolves.toBe(false);

    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  /*
   * A frase chega com acento inconsistente, maiúscula e espaço sobrando — o
   * caso real do ticket 51172 tinha DOIS espaços no meio ("orçamento  para").
   * A comparação é a normalizada, a mesma que a sugestão guarda; comparar cru
   * deixaria a guarda passar batido justamente nos casos que a motivaram.
   */
  it("casa a frase pendente ignorando acento, maiúscula e espaço repetido", async () => {
    comEtiqueta();
    semOrigem();
    (marcadoresPendentes as jest.Mock).mockResolvedValue(
      new Set([FRASE_PENDENTE])
    );

    await expect(
      MarcarLeadOrganicoService(
        50,
        9,
        true,
        "  OLÁ,  gostaria de um   ATENDIMENTO especializado!  "
      )
    ).resolves.toBe(false);
  });

  /*
   * O outro lado: quem escreveu uma frase longa e própria É orgânico. A guarda
   * não pode virar "todo lead com mensagem comprida deixa de ser etiquetado" —
   * isso esvaziaria a etiqueta em vez de corrigi-la.
   */
  it("etiqueta normalmente a frase longa que NÃO está pendente", async () => {
    comEtiqueta();
    semOrigem();
    (marcadoresPendentes as jest.Mock).mockResolvedValue(
      new Set([FRASE_PENDENTE])
    );

    await expect(
      MarcarLeadOrganicoService(
        50,
        9,
        true,
        "bom dia, quanto custa a troca da tela do meu iphone 11?"
      )
    ).resolves.toBe(true);

    expect(TicketTag.create).toHaveBeenCalledWith({ ticketId: 50, tagId: 139 });
  });

  /*
   * A ordem dos filtros é o desenho: comprimento em memória primeiro. Sem isso,
   * cada "oi" de cliente aqueceria o cache de sugestões à toa.
   */
  it("nem consulta a lista de pendentes quando a frase é curta", async () => {
    comEtiqueta();
    semOrigem();

    await expect(
      MarcarLeadOrganicoService(50, 9, true, "oi")
    ).resolves.toBe(true);

    expect(marcadoresPendentes).not.toHaveBeenCalled();
  });

  /*
   * Falhar ao CONFERIR não pode virar uma afirmação. A etiqueta que falta se
   * recupera com `scripts/marcarLeadsOrganicos.ts`; a que sobra vira número no
   * relatório de fechamento por origem, onde alguém corta verba de anúncio.
   */
  it("NÃO etiqueta quando não consegue conferir a lista de pendentes", async () => {
    comEtiqueta();
    semOrigem();
    (marcadoresPendentes as jest.Mock).mockRejectedValue(
      new Error("banco fora")
    );

    await expect(
      MarcarLeadOrganicoService(
        50,
        9,
        true,
        "Olá, gostaria de um atendimento especializado!"
      )
    ).resolves.toBe(false);

    expect(TicketTag.create).not.toHaveBeenCalled();
  });

  /*
   * Os cinco webhooks passam o corpo, mas o parâmetro é opcional: quem chamar
   * sem ele mantém o comportamento antigo em vez de deixar de etiquetar.
   */
  it("mantém o comportamento de antes quando o corpo não é passado", async () => {
    comEtiqueta();
    semOrigem();
    (marcadoresPendentes as jest.Mock).mockResolvedValue(
      new Set([FRASE_PENDENTE])
    );

    await expect(MarcarLeadOrganicoService(50, 9, true)).resolves.toBe(true);
    expect(marcadoresPendentes).not.toHaveBeenCalled();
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
