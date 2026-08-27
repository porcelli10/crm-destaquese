/*
 * O que vai para o público personalizado da Meta.
 *
 * Os dois riscos aqui são silenciosos, e é por isso que estes testes existem:
 *
 *   - **dado em claro**: a API aceitaria, e a violação dos Termos de Públicos
 *     Personalizados só apareceria numa auditoria;
 *   - **normalização divergente**: a Meta normaliza a base dela com estas
 *     mesmas regras, então um hash montado de outro jeito não casa com
 *     ninguém — e o resultado é um público VAZIO, sem erro para explicar.
 */
import crypto from "crypto";
import {
  telefoneParaMeta,
  emailParaMeta,
  nomeParaMeta,
  partesDoNome,
  linhaDoLead,
  leadEhEnviavel,
  montarPayloadDeUsuarios,
  SCHEMA
} from "../publicoDaMeta";

const sha = (v: string) =>
  crypto.createHash("sha256").update(v, "utf8").digest("hex");

describe("telefone", () => {
  it("vira só dígitos com DDI, sem + e sem zero à esquerda", () => {
    expect(telefoneParaMeta("+55 (11) 91565-6962")).toBe("5511915656962");
    expect(telefoneParaMeta("011915656962")).toBe("11915656962");
  });

  it("descarta o que não é telefone alcançável", () => {
    // Hash de lixo não casa com ninguém e só suja o público.
    expect(telefoneParaMeta("123")).toBe("");
    expect(telefoneParaMeta("")).toBe("");
    expect(telefoneParaMeta(null)).toBe("");
  });
});

describe("e-mail", () => {
  it("é aparado e minúsculo", () => {
    expect(emailParaMeta("  Fabio@Gmail.COM ")).toBe("fabio@gmail.com");
  });

  it("o que não parece e-mail vira vazio", () => {
    expect(emailParaMeta("fabio")).toBe("");
    expect(emailParaMeta("a@b")).toBe("");
  });
});

describe("nome", () => {
  it("mantém o ACENTO — tirar de um lado só quebra o casamento", () => {
    // A doc da Meta pede minúsculas sem pontuação, com os especiais em UTF-8;
    // ela não manda remover acento.
    expect(nomeParaMeta("José")).toBe("josé");
    expect(nomeParaMeta("D'Ávila")).toBe("dávila");
  });

  it("nome de uma palavra não repete o primeiro como sobrenome", () => {
    // Repetir inventaria um dado que a pessoa não deu, e um `ln` errado
    // derruba o casamento em vez de ajudar.
    expect(partesDoNome("Carlos")).toEqual({ fn: "carlos", ln: "" });
  });

  it("com mais de duas palavras, pega a primeira e a última", () => {
    expect(partesDoNome("Carlos Eduardo Carrilho")).toEqual({
      fn: "carlos",
      ln: "carrilho"
    });
  });
});

describe("a linha que vai para a Meta", () => {
  it("sai HASHEADA, nunca em claro", () => {
    const linha = linhaDoLead({
      phone: "+55 11 91565-6962",
      email: "Fabio@Gmail.com",
      name: "Carlos Carrilho",
      country: "BR"
    });

    expect(linha).toEqual([
      sha("5511915656962"),
      sha("fabio@gmail.com"),
      sha("carlos"),
      sha("carrilho"),
      sha("br")
    ]);

    // A prova que importa: nenhum dado original aparece no payload.
    const cru = JSON.stringify(linha);
    expect(cru).not.toContain("5511915656962");
    expect(cru).not.toContain("fabio@gmail.com");
    expect(cru).not.toContain("carlos");
  });

  it("campo ausente vai VAZIO, e nunca como hash de string vazia", () => {
    // O hash de "" é a constante e3b0c442… — igual para todo mundo. Mandá-lo
    // faria milhares de leads dividirem o mesmo "e-mail", e a Meta trataria
    // isso como dado de verdade.
    const linha = linhaDoLead({ phone: "5511915656962" });

    expect(linha[SCHEMA.indexOf("EMAIL")]).toBe("");
    expect(linha[SCHEMA.indexOf("LN")]).toBe("");
    expect(linha).not.toContain(sha(""));
  });

  it("a ordem das colunas acompanha o SCHEMA", () => {
    // Trocar a ordem de um lado só manda o telefone no campo do e-mail — a
    // Meta aceita e o público sai vazio.
    expect(SCHEMA).toEqual(["PHONE", "EMAIL", "FN", "LN", "COUNTRY"]);
    expect(linhaDoLead({ phone: "5511915656962" })[0]).toBe(
      sha("5511915656962")
    );
  });
});

describe("quem entra no público", () => {
  it("exige telefone OU e-mail", () => {
    expect(leadEhEnviavel({ name: "Carlos" })).toBe(false);
    expect(leadEhEnviavel({ phone: "5511915656962" })).toBe(true);
    expect(leadEhEnviavel({ email: "a@b.com" })).toBe(true);
  });

  it("o payload descarta quem não tem identificador forte", () => {
    const payload = montarPayloadDeUsuarios([
      { name: "Sem contato" },
      { phone: "5511915656962", name: "Carlos" }
    ]);

    expect(payload.data).toHaveLength(1);
    expect(payload.schema).toEqual(["PHONE", "EMAIL", "FN", "LN", "COUNTRY"]);
  });
});
