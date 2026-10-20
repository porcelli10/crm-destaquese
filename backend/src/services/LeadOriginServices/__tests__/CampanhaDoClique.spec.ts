// A campanha do clique sem UTM e o clique vencendo a frase (2026-10-20).
jest.mock("../../../models/TicketOrigin", () => ({
  __esModule: true,
  default: { bulkCreate: jest.fn(), update: jest.fn() }
}));
jest.mock("../MarcarLeadOrganicoService", () => ({
  __esModule: true,
  TirarEtiquetaOrganico: jest.fn()
}));

import { campanhaDoClique } from "../../../helpers/campanhaDoClique";
import AplicarOrigemAoTicketService, {
  origemDaRegra,
  origemDoClique
} from "../AplicarOrigemAoTicketService";
import TicketOrigin from "../../../models/TicketOrigin";

const mock = (fn: any) => fn as jest.Mock;

// A URL real de um clique da IBTECH, de 18/10.
const PAGINA =
  "https://ibtechmanaus.com/iphones/?gad_source=1&gad_campaignid=24047418162&gbraid=0AAAABEUKNz4LJ2Z6latkNK45ll0dgM7BI&gclid=CjwKCAjwuczWBhA9";

beforeEach(() => {
  jest.clearAllMocks();
  mock(TicketOrigin.bulkCreate).mockImplementation(async (l: any) => l);
});

describe("campanhaDoClique", () => {
  it("lê o gad_campaignid da URL da landing quando não há UTM", () => {
    expect(campanhaDoClique({ pagina: PAGINA })).toBe("24047418162");
  });

  it("o utm_campaign vence o ID", () => {
    expect(campanhaDoClique({ utm_campaign: "Notebook", pagina: PAGINA })).toBe("Notebook");
  });

  it("aceita o gad_campaignid mandado direto pela landing", () => {
    expect(campanhaDoClique({ gad_campaignid: "24056955571" })).toBe("24056955571");
  });

  it("sem nada, nulo — nunca um rótulo inventado", () => {
    expect(campanhaDoClique({ pagina: "https://ibtechmanaus.com/campanha/" })).toBeNull();
    expect(campanhaDoClique({ pagina: "https://x.com/?gad_campaignid=abc" })).toBeNull();
    expect(campanhaDoClique({})).toBeNull();
  });

  it("a origem pelo clique leva a campanha da URL", () => {
    const o = origemDoClique("nr5owdoi", { gclid: "Cj0", pagina: PAGINA });
    expect(o).toMatchObject({ plataforma: "google", campanha: "24047418162", clickId: "Cj0" });
  });
});

describe("o clique vence a frase em quem já tinha origem", () => {
  it("troca só origem SEM clique e sem conversão enviada", async () => {
    const origem = origemDoClique("ovnqln7s", { gclid: "Cj0X", pagina: PAGINA });
    await AplicarOrigemAoTicketService([32588], 9, origem);

    expect(TicketOrigin.update).toHaveBeenCalledTimes(1);
    const [campos, { where }] = mock(TicketOrigin.update).mock.calls[0];
    expect(campos).toMatchObject({ clickId: "Cj0X", campanha: "24047418162", ruleId: null });
    expect(where).toEqual({ ticketId: [32588], companyId: 9, clickId: null, conversionSentAt: null });
  });

  it("origem de frase NÃO sobrescreve nada", async () => {
    const regra: any = { id: 1, plataforma: "google", campanha: "Notebook", marcador: "x" };
    await AplicarOrigemAoTicketService([32588], 9, origemDaRegra(regra));
    expect(TicketOrigin.update).not.toHaveBeenCalled();
  });

  it("código sem clique registrado (sem gclid) NÃO sobrescreve", async () => {
    await AplicarOrigemAoTicketService([32588], 9, origemDoClique("abc12345", null));
    expect(TicketOrigin.update).not.toHaveBeenCalled();
  });
});
