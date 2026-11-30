import {
  OsParaAgenda,
  assinaturaDaAgenda,
  decidirAgendaDaPrevisao,
  descricaoDoEvento,
  montarEventoDaPrevisao,
  tituloDoEvento
} from "../agendaDaPrevisao";

// DATE gravado à meia-noite UTC, como o formulário manda ("2026-12-05").
const PREVISAO = new Date("2026-12-05T00:00:00.000Z");

const os = (parcial: Partial<OsParaAgenda> = {}): OsParaAgenda => ({
  id: 42,
  number: 1083,
  status: "aprovado",
  deliveryForecast: PREVISAO,
  agendaEventoId: null,
  customerName: "RAPHAEL NEGRI MORDENTE",
  equipmentType: "Câmera",
  brand: "Canon",
  model: "EOS R6",
  technicianId: 3,
  ...parcial
});

describe("decidirAgendaDaPrevisao", () => {
  it("cria quando ligado, em andamento, com previsão e sem evento", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os() })).toEqual({ acao: "criar", dia: "2026-12-05" });
  });

  it("desligado: não cria nem atualiza", () => {
    expect(decidirAgendaDaPrevisao({ ligado: false, os: os() }).acao).toBe("nada");
    expect(
      decidirAgendaDaPrevisao({ ligado: false, os: os({ agendaEventoId: "ev1" }), antes: os() }).acao
    ).toBe("nada");
  });

  it("sem previsão e sem evento: nada", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ deliveryForecast: null }) }).acao).toBe("nada");
  });

  it("previsão mudou: atualiza o evento existente", () => {
    const depois = os({ agendaEventoId: "ev1", deliveryForecast: new Date("2026-12-09T00:00:00Z") });
    expect(decidirAgendaDaPrevisao({ ligado: true, os: depois, antes: os({ agendaEventoId: "ev1" }) })).toEqual({
      acao: "atualizar",
      dia: "2026-12-09",
      eventoId: "ev1"
    });
  });

  it("nada que aparece no evento mudou: não chama o Google", () => {
    const antes = os({ agendaEventoId: "ev1" });
    // O total, o diagnóstico etc. não estão no retrato: a assinatura é igual.
    expect(decidirAgendaDaPrevisao({ ligado: true, os: { ...antes }, antes })).toEqual({
      acao: "nada",
      motivo: "evento já está em dia"
    });
  });

  it("status, técnico ou equipamento mudou: atualiza (a descrição/título mudam)", () => {
    const antes = os({ agendaEventoId: "ev1" });
    expect(decidirAgendaDaPrevisao({ ligado: true, os: { ...antes, status: "orcamento" }, antes }).acao).toBe("atualizar");
    expect(decidirAgendaDaPrevisao({ ligado: true, os: { ...antes, technicianId: 9 }, antes }).acao).toBe("atualizar");
    expect(decidirAgendaDaPrevisao({ ligado: true, os: { ...antes, model: "EOS R5" }, antes }).acao).toBe("atualizar");
  });

  it("sem retrato do antes (não dá para comparar): atualiza", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ agendaEventoId: "ev1" }) }).acao).toBe("atualizar");
  });

  it.each(["concluido", "reprovado", "sem_reparo"])("O.S. %s apaga o evento", status => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ status, agendaEventoId: "ev1" }) })).toEqual({
      acao: "apagar",
      eventoId: "ev1"
    });
  });

  it("garantia é andamento: mantém/cria o evento", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ status: "garantia" }) }).acao).toBe("criar");
  });

  it("previsão apagada: apaga o evento", () => {
    expect(
      decidirAgendaDaPrevisao({ ligado: true, os: os({ deliveryForecast: null, agendaEventoId: "ev1" }) })
    ).toEqual({ acao: "apagar", eventoId: "ev1" });
  });

  it("O.S. excluída: apaga o evento", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ agendaEventoId: "ev1" }), excluida: true })).toEqual({
      acao: "apagar",
      eventoId: "ev1"
    });
  });

  it("desligado depois: ainda faz a faxina do evento que o CRM criou", () => {
    expect(decidirAgendaDaPrevisao({ ligado: false, os: os({ status: "concluido", agendaEventoId: "ev1" }) }).acao).toBe(
      "apagar"
    );
    expect(decidirAgendaDaPrevisao({ ligado: false, os: os({ agendaEventoId: "ev1" }), excluida: true }).acao).toBe(
      "apagar"
    );
  });

  it("encerrada sem evento: nada", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ status: "concluido" }) }).acao).toBe("nada");
  });

  it("previsão como string (DATEONLY/JSON) também vale", () => {
    expect(decidirAgendaDaPrevisao({ ligado: true, os: os({ deliveryForecast: "2026-12-05" }) })).toEqual({
      acao: "criar",
      dia: "2026-12-05"
    });
  });
});

describe("texto do evento", () => {
  it("título com número e marca + modelo", () => {
    expect(tituloDoEvento(os())).toBe("Entrega O.S. 1083 · Canon EOS R6");
  });

  it("número curto ganha zeros como no resto do sistema", () => {
    expect(tituloDoEvento(os({ number: 7 }))).toBe("Entrega O.S. 0007 · Canon EOS R6");
  });

  it("sem marca/modelo usa o tipo; sem nada, só o número", () => {
    expect(tituloDoEvento(os({ brand: null, model: "" }))).toBe("Entrega O.S. 1083 · Câmera");
    expect(tituloDoEvento(os({ brand: null, model: null, equipmentType: null }))).toBe("Entrega O.S. 1083");
  });

  it("equipamento todo em maiúsculas (InforOS) é suavizado", () => {
    expect(tituloDoEvento(os({ brand: "NIKON", model: "D750" }))).toBe("Entrega O.S. 1083 · Nikon D750");
    // Com alguma minúscula, fica como a loja escreveu.
    expect(tituloDoEvento(os({ brand: "Canon", model: "EOS R6" }))).toBe("Entrega O.S. 1083 · Canon EOS R6");
  });

  it("descrição: primeiro nome, técnico, status e link — sem telefone nem valor", () => {
    const texto = descricaoDoEvento(os(), {
      tecnico: "Bruno",
      linkDoCrm: "https://atende.exemplo.com/service-orders?os=42"
    });
    expect(texto).toContain("Cliente: Raphael");
    expect(texto).not.toContain("NEGRI");
    expect(texto).toContain("Técnico: Bruno");
    expect(texto).toContain("Status: Aprovado");
    expect(texto).toContain("Abrir no CRM: https://atende.exemplo.com/service-orders?os=42");
  });

  it("sem técnico e sem link, as linhas somem", () => {
    const texto = descricaoDoEvento(os(), {});
    expect(texto).not.toContain("Técnico");
    expect(texto).not.toContain("Abrir no CRM");
    expect(texto).toContain("Status: Aprovado");
  });

  it("compromisso de 1 hora no dia da previsão, no fuso da agenda", () => {
    const evento = montarEventoDaPrevisao(os(), "2026-12-05", {}, { hora: "14:30", fuso: "America/Manaus" });
    expect(evento.start).toEqual({ dateTime: "2026-12-05T14:30:00", timeZone: "America/Manaus" });
    expect(evento.end).toEqual({ dateTime: "2026-12-05T15:30:00", timeZone: "America/Manaus" });
    expect(evento.summary).toBe("Entrega O.S. 1083 · Canon EOS R6");
  });

  it("sem hora nem fuso: 09:00–10:00 em São Paulo", () => {
    const evento = montarEventoDaPrevisao(os(), "2026-12-31", {});
    expect(evento.start).toEqual({ dateTime: "2026-12-31T09:00:00", timeZone: "America/Sao_Paulo" });
    expect(evento.end).toEqual({ dateTime: "2026-12-31T10:00:00", timeZone: "America/Sao_Paulo" });
  });

  it("assinatura ignora o formato da data (Date x string do mesmo dia)", () => {
    expect(assinaturaDaAgenda(os({ deliveryForecast: "2026-12-05" }))).toBe(assinaturaDaAgenda(os()));
  });
});
