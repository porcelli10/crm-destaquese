import { paginaDoClique } from "../paginaDoClique";
import { condicaoDePagina, resumirPaginas } from "../../services/ReportService/fechamentoPorOrigem";

describe("paginaDoClique", () => {
  it("tira esquema, www, query, âncora e a barra do fim", () => {
    expect(
      paginaDoClique("https://www.ibtechmanaus.com/iphones/?gclid=abc&gad_campaignid=24047418162#topo")
    ).toBe("ibtechmanaus.com/iphones");
  });

  it("as três landings da IBTECH ficam separadas", () => {
    const urls = [
      "https://ibtechmanaus.com/campanha/?gad_source=1",
      "https://ibtechmanaus.com/iphones/",
      "https://ibtechmanaus.com/notebook/?utm_source=google"
    ];
    expect(urls.map(paginaDoClique)).toEqual([
      "ibtechmanaus.com/campanha",
      "ibtechmanaus.com/iphones",
      "ibtechmanaus.com/notebook"
    ]);
  });

  it("maiúscula não racha a mesma página", () => {
    expect(paginaDoClique("https://IBTechManaus.com/IPhones/")).toBe(
      paginaDoClique("https://ibtechmanaus.com/iphones")
    );
  });

  it("a raiz vira só o domínio, e o domínio fica (dois sites, dois '/')", () => {
    expect(paginaDoClique("https://ibtechmanaus.com/")).toBe("ibtechmanaus.com");
    expect(paginaDoClique("https://outro.com.br/")).toBe("outro.com.br");
  });

  it("URL sem esquema é lida; lixo e vazio viram null", () => {
    expect(paginaDoClique("ibtechmanaus.com/iphones/")).toBe("ibtechmanaus.com/iphones");
    expect(paginaDoClique("")).toBeNull();
    expect(paginaDoClique(null)).toBeNull();
    expect(paginaDoClique("javascript:alert(1)")).toBeNull();
    expect(paginaDoClique("http://")).toBeNull();
  });
});

describe("filtro e resumo por página", () => {
  it("o texto da página NÃO chega cru ao driver (vai em hex)", () => {
    const sql = condicaoDePagina(["ibtechmanaus.com/iphones"]);
    expect(sql).not.toContain("ibtechmanaus.com/iphones");
    expect(sql).toContain(Buffer.from("ibtechmanaus.com/iphones").toString("hex"));
    expect(sql).toContain(`"TicketOrigins"`);
  });

  it("resumirPaginas converte números e calcula as taxas", () => {
    const [l] = resumirPaginas([
      { pagina: "x.com/a", plataforma: "google", leads: "10", classificados: "4", ganhos: "1", perdas: "3", agendados: "5" }
    ]);
    expect(l).toMatchObject({ page: "x.com/a", leads: 10, won: 1, lost: 3, rate: 25, scheduled: 5, scheduledRate: 50 });
  });
});
