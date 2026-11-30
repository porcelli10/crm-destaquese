import {
  acessoriosDaOs,
  fotosPendentes,
  lerFotosDoReparo,
  mesclarFotosDoReparo,
  problemasDaEntrega
} from "../entregaDaOs";

describe("acessoriosDaOs", () => {
  it("separa por vírgula, ponto e vírgula, barra, quebra de linha e ' e '", () => {
    expect(acessoriosDaOs("BATERIA, ALÇA, TAMPA DE CORPO, OCULAR")).toEqual(["BATERIA", "ALÇA", "TAMPA DE CORPO", "OCULAR"]);
    expect(acessoriosDaOs("bateria e carregador; cartão / bolsa")).toEqual(["bateria", "carregador", "cartão", "bolsa"]);
  });
  it("'sem', 'nenhum', '-' e repetidos não viram acessório", () => {
    expect(acessoriosDaOs("SEM")).toEqual([]);
    expect(acessoriosDaOs("sem acessórios")).toEqual([]);
    expect(acessoriosDaOs("bateria, Bateria, -")).toEqual(["bateria"]);
    expect(acessoriosDaOs(null)).toEqual([]);
  });
});

describe("problemasDaEntrega", () => {
  const base = {
    status: "concluido",
    jaRetirado: false,
    acessorios: ["bateria", "lente"],
    marcados: ["bateria", "lente"],
    conferidoPorId: 20,
    usuarioId: 10,
    conferenteDaEmpresa: true,
    exigirConferencia: true
  };

  it("tudo certo: nenhum problema", () => {
    expect(problemasDaEntrega(base)).toEqual([]);
  });
  it("O.S. não pronta ou já entregue", () => {
    expect(problemasDaEntrega({ ...base, status: "aprovado" })[0]).toMatch(/ainda não está pronta/);
    expect(problemasDaEntrega({ ...base, jaRetirado: true })).toContain("Esta O.S. já foi entregue ao cliente.");
  });
  it("exigindo: acessório faltando, sem conferente, conferente = quem registra", () => {
    expect(problemasDaEntrega({ ...base, marcados: ["BATERIA"] })[0]).toMatch(/Falta: lente/);
    expect(problemasDaEntrega({ ...base, conferidoPorId: null })).toContain("Escolha quem fez a segunda conferência.");
    expect(problemasDaEntrega({ ...base, conferidoPorId: 10 })).toContain("A segunda conferência tem de ser feita por OUTRA pessoa.");
  });
  it("sem exigir: entrega sem checklist nem conferente", () => {
    expect(problemasDaEntrega({ ...base, exigirConferencia: false, marcados: [], conferidoPorId: null })).toEqual([]);
  });
  it("conferente de outra empresa é recusado sempre", () => {
    expect(problemasDaEntrega({ ...base, exigirConferencia: false, conferenteDaEmpresa: false })).toContain(
      "O conferente não é um usuário desta empresa."
    );
  });
});

describe("fotos do reparo", () => {
  it("lê o JSON e descarta lixo e caminho com barra (path traversal)", () => {
    const f = lerFotosDoReparo(
      JSON.stringify([
        { arquivo: "a.jpg", status: "aprovado", em: "2026-12-01T10:00:00Z" },
        { arquivo: "../etc/passwd" },
        { status: "x" },
        "lixo"
      ])
    );
    expect(f).toEqual([{ arquivo: "a.jpg", status: "aprovado", em: "2026-12-01T10:00:00Z", enviada: false }]);
    expect(lerFotosDoReparo("{")).toEqual([]);
  });
  it("a tela não desmarca 'enviada'", () => {
    const gravadas = [{ arquivo: "a.jpg", status: "aprovado", em: "2026-12-01T10:00:00Z", enviada: true }];
    const daTela = [
      { arquivo: "a.jpg", status: "aprovado", em: "2026-12-01T10:00:00Z", enviada: false },
      { arquivo: "b.jpg", status: "aprovado", em: "2026-12-01T11:00:00Z", enviada: true }
    ];
    expect(mesclarFotosDoReparo(gravadas, daTela).map(f => f.enviada)).toEqual([true, false]);
  });
  it("pendentes em ordem de tirada", () => {
    const p = fotosPendentes([
      { arquivo: "b", status: "", em: "2026-12-02T00:00:00Z" },
      { arquivo: "a", status: "", em: "2026-12-01T00:00:00Z" },
      { arquivo: "c", status: "", em: "2026-12-01T05:00:00Z", enviada: true }
    ]);
    expect(p.map(f => f.arquivo)).toEqual(["a", "b"]);
  });
});
