import {
  conferirVariaveis,
  resolverVariaveisDaCampanha
} from "../variaveisDaCampanha";

// O caso real: o follow2 da Empresa 1 ("Olá, {{1}}. ... solicitação de {{2}}").
const FOLLOW2 = {
  "1": { origem: "contato" as const, campo: "primeiroNome" as const, padrao: "cliente" },
  "2": { origem: "card" as const, campoDoCard: "Serviço", padrao: "atendimento" }
};

describe("variável vinda do campo do card (automação)", () => {
  it("preenche o primeiro nome e o campo do card, sem ligar para maiúscula no nome do campo", () => {
    expect(
      resolverVariaveisDaCampanha(FOLLOW2, { name: "Bruna Silva" }, { "serviço": "IA de atendimento" })
    ).toEqual({ "1": "Bruna", "2": "IA de atendimento" });
  });

  it("campo vazio ou ausente cai no texto de reserva", () => {
    expect(resolverVariaveisDaCampanha(FOLLOW2, { name: "5511999999999" }, {})).toEqual({
      "1": "cliente",
      "2": "atendimento"
    });
  });

  it("sem dado e sem reserva, devolve nulo (a Meta recusaria a mensagem inteira)", () => {
    expect(
      resolverVariaveisDaCampanha({ "1": { origem: "card", campoDoCard: "Serviço" } }, { name: "Ana" }, {})
    ).toBeNull();
  });

  it("validação pede o nome do campo e a reserva", () => {
    expect(conferirVariaveis({ "1": { origem: "card" } })).toHaveLength(1);
    expect(conferirVariaveis({ "1": { origem: "card", campoDoCard: "Serviço" } })).toHaveLength(1);
    expect(conferirVariaveis(FOLLOW2)).toEqual([]);
  });
});
