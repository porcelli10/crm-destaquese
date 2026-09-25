/*
 * As duas regras que decidem o que entra no banco pelas rotas do card
 * (`lead-source` e `contact-name`). Vivem no helper porque o
 * `TicketController` arrasta socket e baileys no import — dentro dele, estas
 * regras ficariam sem teste possível.
 */
import {
  ORIGENS_DO_LEAD,
  ehOrigemDoLead,
  nomeDoContatoParaGravar
} from "../origemDoLeadManual";

describe("ehOrigemDoLead", () => {
  it("aceita toda origem da lista", () => {
    for (const o of ORIGENS_DO_LEAD) {
      expect(ehOrigemDoLead(o)).toBe(true);
    }
  });

  it("recusa o que não está na lista", () => {
    // A coluna é STRING: sem esta guarda, qualquer texto entraria e o filtro
    // do relatório passaria a ter valores que a tela não sabe desenhar.
    for (const v of ["tiktok", "INSTAGRAM", " indicacao", "", null, 3, {}]) {
      expect(ehOrigemDoLead(v)).toBe(false);
    }
  });

  it("tem as origens que a operação pede", () => {
    // Indicação e Facebook são o motivo do campo existir (25/09/2026): card
    // criado por API nasce com a conexão de quem o criou, não com a origem.
    expect(ORIGENS_DO_LEAD).toEqual(
      expect.arrayContaining(["instagram", "facebook", "indicacao"])
    );
  });
});

describe("nomeDoContatoParaGravar", () => {
  it("tira os espaços das pontas", () => {
    expect(nomeDoContatoParaGravar("  Daniel Marques ")).toEqual({
      nome: "Daniel Marques",
      motivo: null
    });
  });

  it("recusa vazio e só-espaços", () => {
    // Gravar "" apagaria o nome do contato e o card viraria o número cru.
    for (const v of ["", "   ", null, undefined]) {
      expect(nomeDoContatoParaGravar(v)).toEqual({
        nome: null,
        motivo: "Informe o nome."
      });
    }
  });

  it("recusa nome longo demais, no limite da coluna", () => {
    expect(nomeDoContatoParaGravar("x".repeat(120)).motivo).toBeNull();
    expect(nomeDoContatoParaGravar("x".repeat(121))).toEqual({
      nome: null,
      motivo: "Nome muito longo."
    });
  });
});
