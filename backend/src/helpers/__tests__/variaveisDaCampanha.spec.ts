/*
 * As variáveis `{{n}}` de um template disparado em massa.
 *
 * O que se protege aqui é o constrangimento em escala: um template
 * "Olá {{1}}" com o nome do contato mandaria **"Olá 5592933008264"** para 33%
 * da base (56,6% na IBTECH), porque é assim que um terço dos contatos está
 * gravado. Errar isto não dá erro — sai, e sai para milhares de pessoas.
 */
import {
  ehNomeDeVerdade,
  primeiroNome,
  resolverVariaveisDaCampanha,
  quantosCaemNoPadrao,
  conferirVariaveis,
  MapaDeVariaveis
} from "../variaveisDaCampanha";

describe("ehNomeDeVerdade", () => {
  it("aceita nome de gente", () => {
    expect(ehNomeDeVerdade("Maria")).toBe(true);
    expect(ehNomeDeVerdade("Maria Aparecida")).toBe(true);
    // Nome estranho continua sendo nome: recusá-lo trocaria um
    // constrangimento por outro, o de chamar todo mundo de "cliente".
    expect(ehNomeDeVerdade("Cliente 2")).toBe(true);
    expect(ehNomeDeVerdade("Maria - loja")).toBe(true);
  });

  it("recusa o que é telefone, em qualquer grafia", () => {
    expect(ehNomeDeVerdade("5592933008264")).toBe(false);
    expect(ehNomeDeVerdade("+55 92 93300-8264")).toBe(false);
    expect(ehNomeDeVerdade("(92) 3300-8264")).toBe(false);
  });

  it("recusa vazio e ausência", () => {
    expect(ehNomeDeVerdade("")).toBe(false);
    expect(ehNomeDeVerdade("   ")).toBe(false);
    expect(ehNomeDeVerdade(null)).toBe(false);
    expect(ehNomeDeVerdade(undefined)).toBe(false);
  });
});

describe("primeiroNome", () => {
  it("é a primeira palavra — numa saudação o nome inteiro lê como mala direta", () => {
    expect(primeiroNome("Maria Aparecida da Silva")).toBe("Maria");
    expect(primeiroNome("  João  ")).toBe("João");
    expect(primeiroNome("")).toBe("");
  });
});

describe("resolverVariaveisDaCampanha", () => {
  const MARIA = { name: "Maria Aparecida", number: "5592988887777" };
  const SEM_NOME = { name: "5592933008264", number: "5592933008264" };

  it("valor fixo vale igual para todo mundo", () => {
    const mapa: MapaDeVariaveis = { "1": { origem: "fixo", valor: "10%" } };

    expect(resolverVariaveisDaCampanha(mapa, MARIA)).toEqual({ "1": "10%" });
    expect(resolverVariaveisDaCampanha(mapa, SEM_NOME)).toEqual({ "1": "10%" });
  });

  it("campo do contato traz o valor daquele contato", () => {
    const mapa: MapaDeVariaveis = {
      "1": { origem: "contato", campo: "primeiroNome", padrao: "cliente" },
      "2": { origem: "contato", campo: "nome", padrao: "cliente" },
      "3": { origem: "contato", campo: "numero" }
    };

    expect(resolverVariaveisDaCampanha(mapa, MARIA)).toEqual({
      "1": "Maria",
      "2": "Maria Aparecida",
      "3": "5592988887777"
    });
  });

  it("nome que é NÚMERO cai no padrão — é 1 em cada 3 contatos", () => {
    const mapa: MapaDeVariaveis = {
      "1": { origem: "contato", campo: "primeiroNome", padrao: "cliente" }
    };

    expect(resolverVariaveisDaCampanha(mapa, SEM_NOME)).toEqual({
      "1": "cliente"
    });
  });

  it("o `primeiroNome` passa pela MESMA guarda do nome", () => {
    // Sem isso, "5592933008264" viraria o primeiro (e único) "nome" e sairia
    // inteiro na saudação — a guarda no lugar errado não protege nada.
    const mapa: MapaDeVariaveis = {
      "1": { origem: "contato", campo: "primeiroNome", padrao: "amigo" }
    };

    expect(
      resolverVariaveisDaCampanha(mapa, { name: "+55 92 93300-8264" })
    ).toEqual({ "1": "amigo" });
  });

  it("variável que ficaria VAZIA devolve null — a Meta recusaria o envio", () => {
    /*
     * Parâmetro vazio faz a Meta recusar a mensagem inteira (132000/132012).
     * Devolvendo null, quem chama pula o contato com um motivo legível em vez
     * de somar uma falha que ninguém consegue explicar.
     */
    const semPadrao: MapaDeVariaveis = {
      "1": { origem: "contato", campo: "nome" }
    };
    expect(resolverVariaveisDaCampanha(semPadrao, SEM_NOME)).toBeNull();

    const fixoVazio: MapaDeVariaveis = { "1": { origem: "fixo", valor: "  " } };
    expect(resolverVariaveisDaCampanha(fixoVazio, MARIA)).toBeNull();
  });

  it("normaliza o valor, porque a Meta recusa quebra de linha", () => {
    const mapa: MapaDeVariaveis = {
      "1": { origem: "fixo", valor: "Rua A, 10\nCentro" }
    };

    expect(resolverVariaveisDaCampanha(mapa, MARIA)).toEqual({
      "1": "Rua A, 10 Centro"
    });
  });

  it("template sem variável nenhuma devolve mapa vazio, não null", () => {
    // `null` faria quem chama pular o contato — e um template sem variável é
    // justamente o caso que sempre pôde ser enviado.
    expect(resolverVariaveisDaCampanha({}, MARIA)).toEqual({});
    expect(resolverVariaveisDaCampanha(null, MARIA)).toEqual({});
  });
});

describe("quantosCaemNoPadrao", () => {
  const publico = [
    { name: "Maria" },
    { name: "5592933008264" },
    { name: "" },
    { name: "João Pedro" }
  ];

  it("conta quem não tem nome utilizável", () => {
    const mapa: MapaDeVariaveis = {
      "1": { origem: "contato", campo: "primeiroNome", padrao: "cliente" }
    };

    expect(quantosCaemNoPadrao(mapa, publico)).toBe(2);
  });

  it("é zero quando nenhuma variável usa o nome", () => {
    const mapa: MapaDeVariaveis = {
      "1": { origem: "fixo", valor: "10%" },
      "2": { origem: "contato", campo: "numero" }
    };

    expect(quantosCaemNoPadrao(mapa, publico)).toBe(0);
  });
});

describe("conferirVariaveis", () => {
  it("campo de NOME sem padrão é recusado", () => {
    const erros = conferirVariaveis({
      "1": { origem: "contato", campo: "nome" }
    });

    expect(erros).toHaveLength(1);
    expect(erros[0]).toContain("texto de reserva");
  });

  it("o campo NÚMERO não exige padrão — todo contato tem número", () => {
    expect(
      conferirVariaveis({ "1": { origem: "contato", campo: "numero" } })
    ).toEqual([]);
  });

  it("fixo em branco é recusado", () => {
    expect(conferirVariaveis({ "1": { origem: "fixo", valor: "" } })).toEqual([
      "A variável {{1}} precisa de um texto."
    ]);
  });

  it("campo do contato inválido é recusado", () => {
    const erros = conferirVariaveis({
      "1": { origem: "contato", campo: "sobrenome" as any }
    });

    expect(erros[0]).toContain("campo do contato");
  });

  it("devolve TODOS os erros de uma vez", () => {
    // Senão a pessoa salva quatro vezes para achar os quatro.
    const erros = conferirVariaveis({
      "1": { origem: "fixo", valor: "" },
      "2": { origem: "contato", campo: "nome" },
      "3": { origem: "contato" }
    });

    expect(erros).toHaveLength(3);
  });

  it("configuração vazia não tem erro", () => {
    expect(conferirVariaveis({})).toEqual([]);
    expect(conferirVariaveis(null)).toEqual([]);
  });
});
