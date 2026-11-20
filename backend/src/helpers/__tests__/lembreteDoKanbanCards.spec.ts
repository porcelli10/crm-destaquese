import {
  aindaDeveVerHoje,
  lerModoCards,
  minutosDesdeOHorarioDeHoje,
  montarAvisosDeCards,
  CardParadoComDono,
  DestinoDoFunil,
  DIAS_DO_ADIAMENTO,
  MAX_CARDS_NO_AVISO
} from "../lembreteDoKanban";

const AGORA = Date.parse("2026-11-20T20:00:00Z");
const haDias = (n: number) => new Date(AGORA - n * 86400000).toISOString();

const card = (extra: Partial<CardParadoComDono>): CardParadoComDono => ({
  ticketId: 1,
  uuid: "u-1",
  userId: 10,
  nome: "Maria Souza",
  numero: "5511999992833",
  tagId: 100,
  coluna: "Orçamento enviado",
  pipelineId: 1,
  entrouEm: haDias(9),
  total: 1,
  ...extra
});

const DESTINOS: DestinoDoFunil[] = [
  { tagId: 101, nome: "Agendado", pipelineId: 1, papel: "scheduled" },
  { tagId: 102, nome: "Serviço finalizado", pipelineId: 1, papel: "closed" },
  { tagId: 103, nome: "Perdido", pipelineId: 1, papel: "lost" },
  { tagId: 201, nome: "Delivery agendado", pipelineId: 2, papel: "scheduled" }
];

const USUARIOS = [
  { id: 10, name: "Ana Lins", profile: "user" },
  { id: 11, name: "João", profile: "user" },
  { id: 12, name: "Dono da Loja", profile: "admin" }
];

describe("lerModoCards", () => {
  it("só `enabled` liga; ausente é o resumo de sempre", () => {
    expect(lerModoCards("enabled")).toBe(true);
    expect(lerModoCards("disabled")).toBe(false);
    expect(lerModoCards(undefined)).toBe(false);
    expect(lerModoCards(null)).toBe(false);
  });
});

describe("montarAvisosDeCards", () => {
  it("o atendente recebe os cards DELE, com o nome, a coluna, os dias e os destinos do funil do card", () => {
    const avisos = montarAvisosDeCards(
      [card({ ticketId: 1, total: 2 }), card({ ticketId: 2, total: 2, nome: "Luiz", numero: "5511988888661" })],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    const ana = avisos.get(10)!;
    expect(ana.modo).toBe("cards");
    expect(ana.central).toBe(true);
    expect(ana.titulo).toBe("Ana, 2 cards seus estão parados");
    expect(ana.cards).toHaveLength(2);
    expect(ana.cards[0]).toEqual({
      ticketId: 1,
      uuid: "u-1",
      nome: "Maria Souza (final 2833)",
      coluna: "Orçamento enviado",
      dias: 9,
      semDono: false,
      destinos: {
        scheduled: [{ tagId: 101, nome: "Agendado" }],
        closed: [{ tagId: 102, nome: "Serviço finalizado" }],
        lost: [{ tagId: 103, nome: "Perdido" }]
      }
    });
    expect(ana.outros).toBe(0);
    expect(ana.equipe).toEqual([]);
    expect(ana.diasDoAdiamento).toBe(DIAS_DO_ADIAMENTO);
  });

  it("quem não tem card parado não recebe aviso", () => {
    const avisos = montarAvisosDeCards([card({})], DESTINOS, USUARIOS, AGORA);
    expect(avisos.has(11)).toBe(false);
  });

  it("singular no título, e contato que só tem o número vira 'Contato sem nome'", () => {
    const avisos = montarAvisosDeCards(
      [card({ nome: "5511999992833" })],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    expect(avisos.get(10)!.titulo).toBe("Ana, 1 card seu está parado");
    expect(avisos.get(10)!.cards[0].nome).toBe("Contato sem nome (final 2833)");
  });

  it("o destino é do funil DO CARD: funil sem coluna com o papel fica sem botão", () => {
    const avisos = montarAvisosDeCards(
      [card({ pipelineId: 2, tagId: 200 })],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    expect(avisos.get(10)!.cards[0].destinos).toEqual({
      scheduled: [{ tagId: 201, nome: "Delivery agendado" }],
      closed: [],
      lost: []
    });
  });

  it("a coluna em que o card já está não vira destino", () => {
    const avisos = montarAvisosDeCards(
      [card({ tagId: 101, coluna: "Agendado" })],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    expect(avisos.get(10)!.cards[0].destinos.scheduled).toEqual([]);
  });

  it("'outros' é o que a pessoa tem além do que coube no aviso", () => {
    const cards = Array.from({ length: MAX_CARDS_NO_AVISO }, (_, i) =>
      card({ ticketId: i + 1, total: 12 })
    );
    const avisos = montarAvisosDeCards(cards, DESTINOS, USUARIOS, AGORA);
    expect(avisos.get(10)!.cards).toHaveLength(MAX_CARDS_NO_AVISO);
    expect(avisos.get(10)!.outros).toBe(12 - MAX_CARDS_NO_AVISO);
  });

  it("card sem atendente vai para o admin, que também vê a contagem da equipe", () => {
    const avisos = montarAvisosDeCards(
      [
        card({ ticketId: 1, userId: 10, total: 3 }),
        card({ ticketId: 2, userId: null, total: 7, nome: "Sem Dono" })
      ],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    const admin = avisos.get(12)!;
    expect(admin.titulo).toBe("7 cards sem atendente estão parados");
    expect(admin.cards.map(c => c.ticketId)).toEqual([2]);
    expect(admin.cards[0].semDono).toBe(true);
    expect(admin.outros).toBe(6);
    expect(admin.equipe).toEqual([
      { nome: "Sem atendente", total: 7 },
      { nome: "Ana Lins", total: 3 }
    ]);
    // o atendente comum não recebe card sem dono nem a contagem dos colegas
    expect(avisos.get(10)!.cards.map(c => c.ticketId)).toEqual([1]);
    expect(avisos.get(10)!.equipe).toEqual([]);
  });

  it("admin sem card próprio e sem card sem dono ainda recebe a contagem da equipe", () => {
    const avisos = montarAvisosDeCards(
      [card({ ticketId: 1, userId: 10, total: 3 })],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    const admin = avisos.get(12)!;
    expect(admin.titulo).toBe("Kanban da equipe pra atualizar");
    expect(admin.cards).toEqual([]);
    expect(admin.equipe).toEqual([{ nome: "Ana Lins", total: 3 }]);
  });

  it("ticket repetido (duas etiquetas de coluna) entra uma vez só", () => {
    const avisos = montarAvisosDeCards(
      [card({ ticketId: 1 }), card({ ticketId: 1, tagId: 999 })],
      DESTINOS,
      USUARIOS,
      AGORA
    );
    expect(avisos.get(10)!.cards).toHaveLength(1);
  });

  it("sem card nenhum, mapa vazio", () => {
    expect(montarAvisosDeCards([], DESTINOS, USUARIOS, AGORA).size).toBe(0);
  });
});

describe("aindaDeveVerHoje", () => {
  const em = (minAtras: number) => new Date(AGORA - minAtras * 60000).toISOString();

  it("sem evento nenhum, ainda não viu", () => {
    expect(aindaDeveVerHoje([], AGORA)).toBe(true);
  });

  it("viu, fechou ou foi ao Kanban: encerra o dia", () => {
    expect(aindaDeveVerHoje([{ type: "shown", createdAt: em(5) }], AGORA)).toBe(false);
    expect(
      aindaDeveVerHoje(
        [
          { type: "shown", createdAt: em(50) },
          { type: "dismissed", createdAt: em(49) }
        ],
        AGORA
      )
    ).toBe(false);
  });

  it("'lembrar depois' volta quando o prazo passa, e não antes", () => {
    const eventos = (min: number) => [
      { type: "shown", createdAt: em(min + 1) },
      { type: "later", createdAt: em(min) }
    ];
    expect(aindaDeveVerHoje(eventos(10), AGORA)).toBe(false);
    expect(aindaDeveVerHoje(eventos(31), AGORA)).toBe(true);
  });

  it("mover um card não conta como 'viu' nem reabre o aviso", () => {
    expect(aindaDeveVerHoje([{ type: "moved", createdAt: em(5) }], AGORA)).toBe(true);
  });
});

describe("minutosDesdeOHorarioDeHoje", () => {
  const config = { time: "17:00", weekdays: ["monday", "friday"] };
  // dia 5 = sexta
  it("antes do horário, nada", () => {
    expect(minutosDesdeOHorarioDeHoje(config, { dia: 5, minutosDoDia: 16 * 60 + 59 })).toBeNull();
  });
  it("depois do horário, quantos minutos passaram", () => {
    expect(minutosDesdeOHorarioDeHoje(config, { dia: 5, minutosDoDia: 17 * 60 + 20 })).toBe(20);
    expect(minutosDesdeOHorarioDeHoje(config, { dia: 5, minutosDoDia: 17 * 60 })).toBe(0);
  });
  it("dia que não é de lembrete, nada", () => {
    expect(minutosDesdeOHorarioDeHoje(config, { dia: 6, minutosDoDia: 18 * 60 })).toBeNull();
  });
  it("horário inválido, nada", () => {
    expect(
      minutosDesdeOHorarioDeHoje({ time: "25:99", weekdays: ["friday"] }, { dia: 5, minutosDoDia: 18 * 60 })
    ).toBeNull();
  });
});
