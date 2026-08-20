import {
  ESCOPO_DE_ESCRITA,
  assinaturaDoCrm,
  descricaoComAssinatura,
  descricaoSemAssinatura,
  montarEventoDoGoogle,
  normalizarInstanteLocal,
  papelPermiteEscrever,
  temEscopoDeEscrita
} from "../compromissoDoGoogle";

// `AppError` não estende `Error` neste projeto, então `toThrow(AppError)` relata
// "did not throw" mesmo com a exceção lançada. O jeito que funciona é capturar.
const erroDe = (fn: () => unknown): any => {
  try {
    fn();
    return null;
  } catch (e) {
    return e;
  }
};

describe("papelPermiteEscrever", () => {
  it("aceita owner e writer", () => {
    expect(papelPermiteEscrever("owner")).toBe(true);
    expect(papelPermiteEscrever("writer")).toBe(true);
  });

  it("recusa reader e freeBusyReader", () => {
    expect(papelPermiteEscrever("reader")).toBe(false);
    expect(papelPermiteEscrever("freeBusyReader")).toBe(false);
  });

  it("recusa papel ausente em vez de assumir que dá", () => {
    expect(papelPermiteEscrever(null)).toBe(false);
    expect(papelPermiteEscrever("")).toBe(false);
  });
});

describe("temEscopoDeEscrita", () => {
  it("reconhece o escopo no meio da lista", () => {
    expect(
      temEscopoDeEscrita(
        `email ${ESCOPO_DE_ESCRITA} https://www.googleapis.com/auth/calendar.calendarlist.readonly openid`
      )
    ).toBe(true);
  });

  it("as autorizações antigas, só de leitura, contam como sem escrita", () => {
    expect(
      temEscopoDeEscrita(
        "email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email openid"
      )
    ).toBe(false);
  });

  it("escopo desconhecido não vira promessa de escrita", () => {
    expect(temEscopoDeEscrita(null)).toBe(false);
    expect(temEscopoDeEscrita(undefined)).toBe(false);
  });

  it("não casa por prefixo: calendar.events.readonly não é escrita", () => {
    expect(
      temEscopoDeEscrita(
        "https://www.googleapis.com/auth/calendar.events.readonly"
      )
    ).toBe(false);
  });
});

describe("normalizarInstanteLocal", () => {
  it("completa os segundos", () => {
    expect(normalizarInstanteLocal("2026-08-21T14:30", "o início")).toBe(
      "2026-08-21T14:30:00"
    );
  });

  it("recusa instante com Z, que significaria hora absoluta", () => {
    const erro = erroDe(() =>
      normalizarInstanteLocal("2026-08-21T14:30:00Z", "o início")
    );
    expect(erro).not.toBeNull();
    expect(erro.message).toMatch(/sem fuso/);
  });

  it("recusa instante com offset", () => {
    expect(
      erroDe(() => normalizarInstanteLocal("2026-08-21T14:30:00-03:00", "o início"))
    ).not.toBeNull();
  });

  it("recusa data que casa o formato e não existe", () => {
    const erro = erroDe(() =>
      normalizarInstanteLocal("2026-02-31T10:00", "o início")
    );
    expect(erro).not.toBeNull();
    expect(erro.message).toMatch(/não é uma data válida/);
  });

  it("recusa vazio dizendo qual campo é", () => {
    const erro = erroDe(() => normalizarInstanteLocal("", "o término"));
    expect(erro.message).toMatch(/o término/);
  });
});

describe("assinatura", () => {
  it("escreve quem marcou", () => {
    expect(assinaturaDoCrm("Matheus Andrade")).toBe(
      "— Marcado por Matheus Andrade, pelo CRM"
    );
  });

  it("sem nome, diz equipe em vez de deixar a frase pela metade", () => {
    expect(assinaturaDoCrm(null)).toBe(
      "— Marcado por alguém da equipe, pelo CRM"
    );
  });

  it("editar duas vezes não empilha duas assinaturas", () => {
    const primeira = descricaoComAssinatura("Trazer o aparelho", "Ana");
    const segunda = descricaoComAssinatura(primeira, "Ana");
    expect(segunda).toBe(primeira);
    expect(segunda.match(/Marcado por/g)).toHaveLength(1);
  });

  it("trocar de autor substitui a assinatura, não acrescenta", () => {
    const daAna = descricaoComAssinatura("Orçamento aprovado", "Ana");
    const doJoao = descricaoComAssinatura(daAna, "João");
    expect(doJoao).toBe("Orçamento aprovado\n\n— Marcado por João, pelo CRM");
  });

  it("descrição vazia vira só a assinatura, nunca uma linha em branco solta", () => {
    expect(descricaoComAssinatura("", "Ana")).toBe(
      "— Marcado por Ana, pelo CRM"
    );
  });

  it("só a ÚLTIMA linha é tirada: a mesma frase no corpo fica", () => {
    const texto = "— Marcado por engano no corpo\nfalar com o cliente";
    expect(descricaoSemAssinatura(descricaoComAssinatura(texto, "Ana"))).toBe(
      texto
    );
  });

  it("a descrição do agente de IA sobrevive intacta", () => {
    const doAgente =
      "Agendado pelo agente. Cliente: carlos. Serviço: iPhone 13, vidro trincado.";
    expect(descricaoSemAssinatura(doAgente)).toBe(doAgente);
  });
});

describe("montarEventoDoGoogle", () => {
  const base = {
    titulo: "Diagnóstico — Carlos",
    inicio: "2026-08-21T14:30",
    fim: "2026-08-21T15:00",
    fusoHorario: "America/Sao_Paulo"
  };

  it("manda o fuso NO CAMPO, e a hora sem offset", () => {
    const evento = montarEventoDoGoogle(base);
    expect(evento.start).toEqual({
      dateTime: "2026-08-21T14:30:00",
      timeZone: "America/Sao_Paulo"
    });
    expect(evento.end).toEqual({
      dateTime: "2026-08-21T15:00:00",
      timeZone: "America/Sao_Paulo"
    });
  });

  it("o fuso é o DA AGENDA — Cuiabá não vira São Paulo", () => {
    const evento = montarEventoDoGoogle({
      ...base,
      fusoHorario: "America/Cuiaba"
    });
    // A hora digitada é a hora da loja: ela não pode ser deslocada por causa do
    // fuso do servidor nem do navegador.
    expect(evento.start.dateTime).toBe("2026-08-21T14:30:00");
    expect(evento.start.timeZone).toBe("America/Cuiaba");
  });

  it("recusa término anterior ao início", () => {
    const erro = erroDe(() =>
      montarEventoDoGoogle({ ...base, fim: "2026-08-21T14:00" })
    );
    expect(erro).not.toBeNull();
    expect(erro.message).toMatch(/depois do início/);
  });

  it("recusa compromisso de duração zero", () => {
    expect(
      erroDe(() => montarEventoDoGoogle({ ...base, fim: base.inicio }))
    ).not.toBeNull();
  });

  it("aceita compromisso que vira o dia", () => {
    const evento = montarEventoDoGoogle({
      ...base,
      inicio: "2026-08-21T23:30",
      fim: "2026-08-22T00:30"
    });
    expect(evento.end.dateTime).toBe("2026-08-22T00:30:00");
  });

  it("recusa título vazio", () => {
    const erro = erroDe(() => montarEventoDoGoogle({ ...base, titulo: "   " }));
    expect(erro.message).toMatch(/título/);
  });

  it("sem fuso da agenda, manda escolher a agenda de novo", () => {
    const erro = erroDe(() =>
      montarEventoDoGoogle({ ...base, fusoHorario: "" })
    );
    expect(erro.message).toMatch(/fuso horário/);
  });

  it("não manda `location` quando não há local", () => {
    expect(montarEventoDoGoogle(base).location).toBeUndefined();
    expect(montarEventoDoGoogle({ ...base, local: "  " }).location).toBeUndefined();
  });

  it("corta título comprido em vez de recusar o compromisso", () => {
    const evento = montarEventoDoGoogle({ ...base, titulo: "x".repeat(500) });
    expect(evento.summary).toHaveLength(200);
    expect(evento.summary.endsWith("…")).toBe(true);
  });

  it("a assinatura entra na descrição", () => {
    const evento = montarEventoDoGoogle({
      ...base,
      descricao: "Cliente vai trazer a nota",
      autor: "Ana"
    });
    expect(evento.description).toBe(
      "Cliente vai trazer a nota\n\n— Marcado por Ana, pelo CRM"
    );
  });
});
