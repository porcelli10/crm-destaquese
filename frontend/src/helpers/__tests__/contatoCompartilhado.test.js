/*
 * O parser do contato compartilhado.
 *
 * O que importa aqui é a fronteira: errar para o lado de reconhecer demais
 * troca uma frase do cliente por um card; errar para o lado de reconhecer de
 * menos devolve o defeito original — o JSON cru no meio da conversa.
 *
 * Os payloads usados são os REAIS, copiados da produção em 2026-08-28.
 */
import {
  lerContatosCompartilhados,
  resumoDeContatos,
} from "../contatoCompartilhado";

/** O caso que motivou a correção, com base64 de vCard e tudo. */
const UM_CONTATO = JSON.stringify([
  {
    name: {
      first_name: "Fortmaxx",
      last_name: "Elu",
      formatted_name: "Fortmaxx Elu",
    },
    phones: [
      { phone: "+55 98 9944-1111", wa_id: "559899441111", type: "Celular" },
    ],
    vcard: "QkVHSU46VkNBUkQKVkVSU0lPTjozLjAK",
    origin: "other",
  },
]);

describe("lerContatosCompartilhados", () => {
  it("lê o payload real do WhatsApp", () => {
    const [contato] = lerContatosCompartilhados(UM_CONTATO);

    expect(contato.nome).toBe("Fortmaxx Elu");
    expect(contato.telefones).toEqual([
      { numero: "+55 98 9944-1111", waId: "559899441111", tipo: "Celular" },
    ]);
  });

  it("monta o nome pelas partes quando não há formatted_name", () => {
    const corpo = JSON.stringify([
      {
        name: { first_name: "RITECH", middle_name: "Eletronicos" },
        phones: [{ phone: "+55 62 9458-8045", wa_id: "556294588045" }],
        vcard: "x",
      },
    ]);

    expect(lerContatosCompartilhados(corpo)[0].nome).toBe(
      "RITECH Eletronicos"
    );
  });

  it("guarda a organização só quando ela acrescenta algo", () => {
    // Em 94 das 633 medidas o `org.company` é idêntico ao nome, e repeti-lo
    // logo abaixo no card não informa nada.
    const igual = JSON.stringify([
      {
        name: { formatted_name: "RITECH ELETRÔNICOS" },
        org: { company: "RITECH ELETRÔNICOS" },
        phones: [{ phone: "+55 62 9458-8045" }],
        vcard: "x",
      },
    ]);
    const diferente = JSON.stringify([
      {
        name: { formatted_name: "João" },
        org: { company: "Fortmaxx" },
        phones: [{ phone: "+55 62 9458-8045" }],
        vcard: "x",
      },
    ]);

    expect(lerContatosCompartilhados(igual)[0].organizacao).toBeNull();
    expect(lerContatosCompartilhados(diferente)[0].organizacao).toBe(
      "Fortmaxx"
    );
  });

  it("acha o telefone dentro do vCard quando o payload não traz `phones`", () => {
    /*
     * São 2 das 633, e sem isto o card mostraria um nome e mais nada — pior
     * que o JSON, porque parece completo.
     */
    const vcard = Buffer.from(
      [
        "BEGIN:VCARD",
        "VERSION:3.0",
        "FN:Fortmaxx Elu",
        "item1.TEL;waid=559899441111:+55 98 9944-1111",
        "END:VCARD",
      ].join("\n")
    ).toString("base64");

    const contato = lerContatosCompartilhados(
      JSON.stringify([{ name: { formatted_name: "Fortmaxx Elu" }, vcard }])
    )[0];

    expect(contato.telefones).toHaveLength(1);
    expect(contato.telefones[0].numero).toBe("+55 98 9944-1111");
  });

  it("base64 quebrado não derruba a leitura", () => {
    const contato = lerContatosCompartilhados(
      JSON.stringify([
        { name: { formatted_name: "Sem número" }, vcard: "!!!nao-e-base64!!!" },
      ])
    )[0];

    expect(contato.nome).toBe("Sem número");
    expect(contato.telefones).toEqual([]);
  });

  it("junta o número repetido numa linha só", () => {
    const corpo = JSON.stringify([
      {
        name: { formatted_name: "Duplicado" },
        phones: [
          { phone: "+55 62 9458-8045", wa_id: "556294588045", type: "CELL" },
          { phone: "+556294588045", wa_id: "556294588045", type: "WORK" },
        ],
        vcard: "x",
      },
    ]);

    expect(lerContatosCompartilhados(corpo)[0].telefones).toHaveLength(1);
  });

  it("lê a mensagem com vários contatos", () => {
    const corpo = JSON.stringify([
      { name: { formatted_name: "Um" }, phones: [{ phone: "+55 1" }] },
      { name: { formatted_name: "Dois" }, phones: [{ phone: "+55 2" }] },
    ]);

    expect(lerContatosCompartilhados(corpo)).toHaveLength(2);
  });

  describe("o que NÃO é um contato compartilhado", () => {
    // Devolver `null` faz quem chama desenhar o texto normalmente. Um card
    // aqui trocaria a frase do cliente por uma caixa vazia.
    it.each([
      ["texto comum", "bom dia, tudo bem?"],
      ["texto que começa parecido", '[{"isto":"não é contato"}]'],
      ["JSON quebrado no meio", '[{"vcard":"abc"'],
      ["array vazio", "[]"],
      ["objeto solto", '{"vcard":"abc"}'],
      ["vazio", ""],
      ["nulo", null],
      ["número", 42],
      ["localização", "https://maps.google.com/maps?q=-23,-46"],
    ])("%s", (_rotulo, corpo) => {
      expect(lerContatosCompartilhados(corpo)).toBeNull();
    });

    it("payload de contato sem nome e sem telefone", () => {
      expect(
        lerContatosCompartilhados('[{"vcard":"","origin":"other"}]')
      ).toBeNull();
    });
  });

  it("cai no número quando o contato só tem telefone", () => {
    const contato = lerContatosCompartilhados(
      '[{"phones":[{"phone":"+55 62 9458-8045"}],"vcard":"x"}]'
    )[0];

    expect(contato.nome).toBe("+55 62 9458-8045");
  });
});

describe("resumoDeContatos", () => {
  const nomes = (...ns) => ns.map((nome) => ({ nome, telefones: [] }));

  it("um contato", () => {
    expect(resumoDeContatos(nomes("Fortmaxx Elu"))).toBe(
      "Contato: Fortmaxx Elu"
    );
  });

  it("dois contatos", () => {
    expect(resumoDeContatos(nomes("Ana", "Bruno"))).toBe(
      "Contatos: Ana e Bruno"
    );
  });

  it("muitos contatos: conta o resto em vez de listar", () => {
    // Três mensagens em produção trazem 257 contatos, e na lista de
    // atendimentos cabe uma linha.
    const muitos = nomes(...Array.from({ length: 257 }, (_, i) => `C${i}`));

    expect(resumoDeContatos(muitos)).toBe("257 contatos: C0, C1 e mais 255");
  });

  it("lista vazia não vira frase", () => {
    expect(resumoDeContatos([])).toBe("");
    expect(resumoDeContatos(null)).toBe("");
  });
});
