import {
  destinatarioDoAviso,
  instanteDoAviso,
  lerData,
  normalizarTarefa,
  situacaoDaTarefa,
  LEMBRETE_MAXIMO_MIN
} from "../tarefa";

describe("lerData", () => {
  it("vazio e nulo são 'sem prazo'; ilegível é erro, não 'sem prazo'", () => {
    expect(lerData("")).toBeNull();
    expect(lerData(null)).toBeNull();
    expect(lerData(undefined)).toBeNull();
    expect(lerData("amanha 14h")).toBe("invalida");
  });

  it("lê ISO (o que o datetime-local vira) e Date", () => {
    expect((lerData("2026-09-22T14:00:00.000Z") as Date).toISOString()).toBe(
      "2026-09-22T14:00:00.000Z"
    );
    const d = new Date(2026, 0, 1);
    expect(lerData(d)).toBe(d);
  });
});

describe("instanteDoAviso", () => {
  it("é o prazo menos o lembrete; sem prazo não há aviso", () => {
    const prazo = new Date("2026-09-22T14:00:00Z");
    expect(instanteDoAviso(prazo, 30)?.toISOString()).toBe(
      "2026-09-22T13:30:00.000Z"
    );
    expect(instanteDoAviso(prazo, 0)?.toISOString()).toBe(prazo.toISOString());
    expect(instanteDoAviso(null, 30)).toBeNull();
  });

  it("lembrete negativo ou lixo conta como zero", () => {
    const prazo = new Date("2026-09-22T14:00:00Z");
    expect(instanteDoAviso(prazo, -5)?.toISOString()).toBe(prazo.toISOString());
    expect(instanteDoAviso(prazo, NaN)?.toISOString()).toBe(prazo.toISOString());
  });
});

describe("normalizarTarefa", () => {
  it("devolve TODOS os erros de uma vez", () => {
    const r = normalizarTarefa({
      title: "   ",
      dueAt: "ontem",
      remindMinutesBefore: -1
    });
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.erros).toHaveLength(3);
  });

  it("apara o título, corta a descrição e calcula o notifyAt", () => {
    const r = normalizarTarefa({
      title: "  Ligar para a Maria  ",
      description: "x".repeat(5000),
      dueAt: "2026-09-22T14:00:00.000Z",
      remindMinutesBefore: "15"
    });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.tarefa.title).toBe("Ligar para a Maria");
      expect(r.tarefa.description).toHaveLength(4000);
      expect(r.tarefa.remindMinutesBefore).toBe(15);
      expect(r.tarefa.notifyAt?.toISOString()).toBe("2026-09-22T13:45:00.000Z");
    }
  });

  it("lembrete sem prazo cai em zero em vez de recusar — a tela manda o padrão do seletor", () => {
    const r = normalizarTarefa({ title: "Conferir peça", remindMinutesBefore: 30 });
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.tarefa.dueAt).toBeNull();
      expect(r.tarefa.remindMinutesBefore).toBe(0);
      expect(r.tarefa.notifyAt).toBeNull();
    }
  });

  it("recusa lembrete acima de uma semana e título longo demais", () => {
    const r = normalizarTarefa({
      title: "a".repeat(201),
      dueAt: "2026-09-22T14:00:00.000Z",
      remindMinutesBefore: LEMBRETE_MAXIMO_MIN + 1
    });
    expect(r.ok).toBe(false);
    if (r.ok === false) expect(r.erros).toHaveLength(2);
  });

  it("descrição vazia vira nulo, não string vazia", () => {
    const r = normalizarTarefa({ title: "x", description: "   " });
    if (r.ok) expect(r.tarefa.description).toBeNull();
  });
});

describe("situacaoDaTarefa", () => {
  const agora = new Date(2026, 8, 21, 10, 0, 0);

  it("concluída é concluída mesmo com prazo no passado — atraso pago não é vencido", () => {
    expect(
      situacaoDaTarefa({ status: "concluida", dueAt: new Date(2026, 8, 1) }, agora)
    ).toBe("concluida");
  });

  it("pendente com prazo no passado é vencida; hoje mais tarde é 'hoje'; depois é futura", () => {
    expect(
      situacaoDaTarefa({ status: "pendente", dueAt: new Date(2026, 8, 21, 9) }, agora)
    ).toBe("vencida");
    expect(
      situacaoDaTarefa({ status: "pendente", dueAt: new Date(2026, 8, 21, 15) }, agora)
    ).toBe("hoje");
    expect(
      situacaoDaTarefa({ status: "pendente", dueAt: new Date(2026, 8, 22, 9) }, agora)
    ).toBe("futura");
  });

  it("sem prazo, ou prazo ilegível, é 'sem_prazo'", () => {
    expect(situacaoDaTarefa({ status: "pendente", dueAt: null }, agora)).toBe(
      "sem_prazo"
    );
    expect(
      situacaoDaTarefa({ status: "pendente", dueAt: "lixo" }, agora)
    ).toBe("sem_prazo");
  });

  it("aceita a data como string ISO (é como chega do banco pelo JSON)", () => {
    expect(
      situacaoDaTarefa(
        { status: "pendente", dueAt: new Date(2026, 8, 20).toISOString() },
        agora
      )
    ).toBe("vencida");
  });
});

describe("destinatarioDoAviso", () => {
  it("o responsável; sem ele, quem criou; sem os dois, ninguém", () => {
    expect(destinatarioDoAviso({ userId: 5, createdBy: 2 })).toBe(5);
    expect(destinatarioDoAviso({ userId: null, createdBy: 2 })).toBe(2);
    expect(destinatarioDoAviso({ userId: null, createdBy: null })).toBeNull();
  });
});
