import {
  ehColunaDeOrcamento,
  ehColunaDePerda,
  classificarOrcamento,
  faixaDeEspera,
  mediana
} from "../orcamentoEnviado";

const enviadoEm = new Date("2026-11-10T12:00:00Z");
const depois = (h: number) => new Date(enviadoEm.getTime() + h * 3600000);

describe("ehColunaDeOrcamento", () => {
  it("reconhece as colunas de orçamento enviado da base", () => {
    for (const nome of [
      "Orçamento enviado",
      "Recuperar orçamento",
      "ORÇAMENTO ENVIADO",
      "Orçamento Enviado Whatsapp - Canoas",
      "Orçamento/Em aprovação",
      "ORÇAMENTO PÓS VISITA"
    ]) {
      expect(ehColunaDeOrcamento(nome)).toBe(true);
    }
  });

  it("deixa de fora o antes e o depois do envio", () => {
    for (const nome of [
      "AGUARDANDO ORÇAMENTO",
      "Orçamento/Em avaliação Aparelho em loja - Porto Alegre",
      "lixeira de orçamentos enviados e o cliente não quer fazer",
      "Agendado",
      "Fechado"
    ]) {
      expect(ehColunaDeOrcamento(nome)).toBe(false);
    }
  });

  it("o papel declarado vence o nome", () => {
    expect(ehColunaDeOrcamento("Orçamento enviado", "lost")).toBe(false);
    expect(ehColunaDeOrcamento("Orçamento enviado", "other")).toBe(true);
  });
});

describe("ehColunaDePerda", () => {
  it("papel lost ou nome de perda", () => {
    expect(ehColunaDePerda("9 - PERDIDO/ RECUSADO")).toBe(true);
    expect(ehColunaDePerda("Compareceu/Não fechou")).toBe(true);
    expect(ehColunaDePerda("Qualquer", "lost")).toBe(true);
    expect(ehColunaDePerda("Perdido", "other")).toBe(false);
    expect(ehColunaDePerda("Agendado")).toBe(false);
  });
});

describe("classificarOrcamento", () => {
  it("sem nenhuma mensagem do cliente é sem retorno", () => {
    expect(classificarOrcamento({ enviadoEm, respostas: [] }).situacao).toBe("sem_retorno");
  });

  it("respondeu sem decidir", () => {
    const r = classificarOrcamento({ enviadoEm, respostas: [{ body: "quanto tempo demora?", createdAt: depois(1) }] });
    expect(r.situacao).toBe("respondeu");
  });

  it("aceite na conversa vira aprovado, com a fonte", () => {
    const r = classificarOrcamento({ enviadoEm, respostas: [{ body: "Pode fazer", createdAt: depois(2) }] });
    expect(r).toMatchObject({ situacao: "aprovado", fonte: "conversa" });
  });

  it("vale a ÚLTIMA decisão na conversa", () => {
    const r = classificarOrcamento({
      enviadoEm,
      respostas: [
        { body: "não vou fazer", createdAt: depois(1) },
        { body: "pensei melhor, pode fazer", createdAt: depois(5) }
      ]
    });
    expect(r.situacao).toBe("aprovado");
  });

  it("coluna registrada pela equipe vence a conversa, e a mais recente vale", () => {
    expect(
      classificarOrcamento({
        enviadoEm,
        perdidoEm: depois(3),
        respostas: [{ body: "pode fazer", createdAt: depois(1) }]
      }).situacao
    ).toBe("recusado");
    expect(
      classificarOrcamento({ enviadoEm, perdidoEm: depois(3), aprovadoEm: depois(9), respostas: [] })
    ).toMatchObject({ situacao: "aprovado", fonte: "coluna" });
  });

  it("motivo de finalização decide quando não há coluna", () => {
    expect(classificarOrcamento({ enviadoEm, motivoResultado: "perda", respostas: [] }).situacao).toBe("recusado");
    expect(classificarOrcamento({ enviadoEm, motivoResultado: "neutro", respostas: [] }).situacao).toBe("sem_retorno");
  });
});

describe("faixaDeEspera e mediana", () => {
  it("faixas pelo tempo desde o envio", () => {
    const agora = enviadoEm.getTime();
    expect(faixaDeEspera(enviadoEm, agora + 3600000)).toBe("ate1d");
    expect(faixaDeEspera(enviadoEm, agora + 2 * 86400000)).toBe("de1a3d");
    expect(faixaDeEspera(enviadoEm, agora + 5 * 86400000)).toBe("de3a7d");
    expect(faixaDeEspera(enviadoEm, agora + 10 * 86400000)).toBe("mais7d");
  });

  it("mediana", () => {
    expect(mediana([])).toBeNull();
    expect(mediana([5, 1, 3])).toBe(3);
    expect(mediana([1, 2, 3, 10])).toBe(2.5);
  });
});

describe("papel 'quote' e coluna de aprovação", () => {
  const { ehColunaDeAprovacao } = require("../orcamentoEnviado");
  it("coluna marcada como orçamento entra, qualquer que seja o nome", () => {
    expect(ehColunaDeOrcamento("3 - AGUARDANDO CLIENTE", "quote")).toBe(true);
  });
  it("aprovado é aprovação; aprovação (a espera) não", () => {
    expect(ehColunaDeAprovacao("4 - APROVADO/ EM EXECUÇÃO")).toBe(true);
    expect(ehColunaDeAprovacao("Orçamento/Em aprovação")).toBe(false);
    expect(ehColunaDeAprovacao("Qualquer", "closed")).toBe(true);
  });
});

describe("decisão marcada à mão", () => {
  it("vence coluna e conversa", () => {
    const r = classificarOrcamento({
      enviadoEm,
      decisaoManual: "recusado",
      decisaoManualEm: depois(4),
      aprovadoEm: depois(2),
      respostas: [{ body: "pode fazer", createdAt: depois(1) }]
    });
    expect(r).toMatchObject({ situacao: "recusado", fonte: "manual" });
  });
  it("nula (limpar) devolve à dedução", () => {
    expect(classificarOrcamento({ enviadoEm, decisaoManual: null, respostas: [] }).situacao).toBe("sem_retorno");
  });
});
