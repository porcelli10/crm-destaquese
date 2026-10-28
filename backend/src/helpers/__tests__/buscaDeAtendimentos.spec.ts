import { Op } from "sequelize";

import {
  condicaoDeContato,
  condicaoDeMensagem,
  digitosDaBusca,
  palavrasDaBusca,
  palavrasDoCorpo,
  trechoDaMensagemAchada
} from "../buscaDeAtendimentos";

describe("busca por palavras nas mensagens (como o WhatsApp)", () => {
  it("separa as palavras, mantém o acento e descarta as de uma letra", () => {
    expect(palavrasDoCorpo("  Boleto e PAGO ")).toEqual(["boleto", "pago"]);
    expect(palavrasDoCorpo("João")).toEqual(["joão"]);
  });

  it("só uma letra: vale o termo inteiro", () => {
    expect(palavrasDoCorpo("a")).toEqual(["a"]);
    expect(palavrasDoCorpo("   ")).toEqual([]);
  });

  it("exige TODAS as palavras, cada uma no corpo OU na transcrição", () => {
    const c = condicaoDeMensagem("boleto pago");
    expect(c[Op.and]).toHaveLength(2);
    expect(c[Op.and][0][Op.or]).toHaveLength(2);
  });

  it("escapa os curingas do LIKE", () => {
    const c = condicaoDeMensagem("50%");
    const like = c[Op.and][0][Op.or][0].logic[Op.like];
    expect(like).not.toBe("%50%%");
    expect(like.startsWith("%50")).toBe(true);
  });

  it("nada a buscar devolve null", () => {
    expect(condicaoDeMensagem("")).toBeNull();
  });

  it("o trecho fica em volta da palavra achada", () => {
    const corpo = `${"x ".repeat(80)}o boleto já foi pago ${"y ".repeat(80)}`;
    const t = trechoDaMensagemAchada(corpo, null, "pago boleto");
    expect(t).toContain("boleto já foi pago");
    expect(t.startsWith("…")).toBe(true);
  });

  it("usa a transcrição quando a palavra só está no áudio", () => {
    expect(trechoDaMensagemAchada("", "manda o boleto", "boleto")).toBe(
      "manda o boleto"
    );
  });
});

describe("palavrasDaBusca", () => {
  it("normaliza o acento — era o que escondia 50 dos 69 'João'", () => {
    // Medido na IBTECH: "joao" achava 19 nomes de 69. E "joão" achava 50,
    // deixando de fora os 19 escritos sem acento: nenhuma das duas grafias
    // achava todo mundo.
    expect(palavrasDaBusca("João")).toEqual(["joao"]);
    expect(palavrasDaBusca("JOÃO")).toEqual(["joao"]);
    expect(palavrasDaBusca("joao")).toEqual(["joao"]);
  });

  it("quebra em palavras, para casar em qualquer ordem", () => {
    // "silva maria" tem de achar "Maria Silva" — o LIKE da frase inteira não
    // achava.
    expect(palavrasDaBusca("silva maria")).toEqual(["silva", "maria"]);
  });

  it("colapsa espaço repetido e apara as pontas", () => {
    expect(palavrasDaBusca("  maria   silva  ")).toEqual(["maria", "silva"]);
  });

  it("corta em 6 palavras — acima disso não é busca, é frase", () => {
    expect(palavrasDaBusca("a b c d e f g h")).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f"
    ]);
  });

  it("termo vazio não vira palavra nenhuma", () => {
    expect(palavrasDaBusca("")).toEqual([]);
    expect(palavrasDaBusca("   ")).toEqual([]);
    expect(palavrasDaBusca(null)).toEqual([]);
  });

  it("cedilha e til viram a letra base, não desaparecem", () => {
    expect(palavrasDaBusca("Conceição")).toEqual(["conceicao"]);
  });
});

describe("digitosDaBusca", () => {
  it("tira a formatação do telefone — 92 99401-3297 achava ZERO", () => {
    // A coluna guarda só dígitos; o LIKE com a máscara não casava nada.
    expect(digitosDaBusca("92 99401-3297")).toBe("92994013297");
    expect(digitosDaBusca("(83) 98670-8227")).toBe("83986708227");
  });

  it("menos de 4 dígitos NÃO é busca por número", () => {
    // "13" viria de "casa 13" ou de um ano no nome, e `number LIKE '%13%'`
    // casaria com metade da base.
    expect(digitosDaBusca("13")).toBe("");
    expect(digitosDaBusca("ana 13")).toBe("");
  });

  it("nome puro não tem dígito", () => {
    expect(digitosDaBusca("maria silva")).toBe("");
  });

  it("dígitos espalhados no meio de letras contam juntos", () => {
    expect(digitosDaBusca("os 14507 do miguel")).toBe("14507");
  });
});

describe("condicaoDeContato", () => {
  it("todas as palavras têm de casar — Op.and entre elas", () => {
    const c: any = condicaoDeContato("maria silva");

    expect(c[Op.and]).toHaveLength(2);
  });

  it("nome OU número, quando o termo tem os dois", () => {
    const c: any = condicaoDeContato("maria 14507");

    // Ninguém digita "maria 9401" esperando casar metade em cada campo: o
    // número é uma alternativa INTEIRA.
    expect(c[Op.or]).toHaveLength(2);
  });

  it("número puro casa no NÚMERO e também no NOME", () => {
    /*
     * Não é redundância: muito contato desta base se chama pelo próprio número
     * — "558396183020" e "mariabarrosocavalcante" são nomes reais da produção,
     * gravados assim porque ninguém nomeou o contato. Procurar só na coluna
     * `number` deixaria de achar quem tem o número escrito no nome.
     */
    const c: any = condicaoDeContato("9294013297");

    expect(c[Op.or]).toHaveLength(2);
    expect(c[Op.or][1]).toEqual({ number: { [Op.like]: "%9294013297%" } });
  });

  it("termo sem nada devolve NULO, não uma condição que casa com tudo", () => {
    expect(condicaoDeContato("")).toBeNull();
    expect(condicaoDeContato("   ")).toBeNull();
    expect(condicaoDeContato(null)).toBeNull();
  });

  it("um número curto sozinho ainda vale como palavra", () => {
    // "13" não é telefone, mas pode ser parte do nome ("Grupo 13").
    const c: any = condicaoDeContato("13");

    expect(c[Op.and]).toHaveLength(1);
    expect(c.number).toBeUndefined();
  });
});
