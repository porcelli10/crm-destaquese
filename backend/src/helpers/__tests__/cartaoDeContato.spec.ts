import {
  contatosDaCloudApi,
  lerCartaoDeContato,
  telefoneDoCartao,
  textoDoCartao,
  vcardDoCartao
} from "../cartaoDeContato";

describe("cartaoDeContato", () => {
  it("telefone nacional ganha o 55; internacional passa; estranho é vazio", () => {
    expect(telefoneDoCartao("(31) 98957-5970")).toBe("5531989575970");
    expect(telefoneDoCartao("31 2526-5307")).toBe("553125265307");
    expect(telefoneDoCartao("+55 31 3889-2885")).toBe("553138892885");
    expect(telefoneDoCartao("123")).toBe("");
    expect(telefoneDoCartao(undefined)).toBe("");
  });

  it("lê objeto e string JSON; sem nome ou telefone é null", () => {
    expect(lerCartaoDeContato({ nome: " Oficina  Castelo ", telefone: "(31) 98957-5970" })).toEqual({
      nome: "Oficina Castelo",
      telefone: "5531989575970"
    });
    expect(lerCartaoDeContato('{"nome":"Savassi","telefone":"3125265307"}')).toEqual({
      nome: "Savassi",
      telefone: "553125265307"
    });
    expect(lerCartaoDeContato({ nome: "", telefone: "3125265307" })).toBeNull();
    expect(lerCartaoDeContato({ nome: "X", telefone: "12" })).toBeNull();
    expect(lerCartaoDeContato("não é json")).toBeNull();
    expect(lerCartaoDeContato(undefined)).toBeNull();
  });

  it("monta Cloud API, vCard e texto", () => {
    const c = { nome: "Oficina Castelo", telefone: "5531989575970" };
    expect(contatosDaCloudApi(c)).toEqual([
      {
        name: { formatted_name: "Oficina Castelo", first_name: "Oficina Castelo" },
        phones: [{ phone: "+5531989575970", wa_id: "5531989575970", type: "WORK" }]
      }
    ]);
    // o painel reconhece o card pela pista "formatted_name"
    expect(JSON.stringify(contatosDaCloudApi(c))).toMatch(/"formatted_name"\s*:/);
    expect(vcardDoCartao(c)).toContain("TEL;type=CELL;type=VOICE;waid=5531989575970:+5531989575970");
    expect(textoDoCartao(c)).toBe("Oficina Castelo: +5531989575970");
  });
});
