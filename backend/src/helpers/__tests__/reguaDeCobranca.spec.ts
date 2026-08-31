import {
  avisosDasEtapas,
  canaisDaEtapa,
  cobradoHaPouco,
  decidirCobranca,
  diferencaEmDias,
  EtapaDaRegua,
  etapaAplicavel,
  ETAPAS_SUGERIDAS,
  validarEtapas
} from "../reguaDeCobranca";

/** 12:00 UTC = 09:00 no Brasil. Um instante sem ambiguidade de fuso. */
const HOJE = new Date("2026-08-31T12:00:00Z");

/**
 * As 02:30 UTC são as 23:30 do dia ANTERIOR no Brasil.
 *
 * É a única hora em que um erro de fuso aparece, e por isso ela existe aqui:
 * conferir a régua às 12:00 UTC passaria com a implementação errada.
 */
const MADRUGADA = new Date("2026-08-31T02:30:00Z");

const etapa = (over: Partial<EtapaDaRegua> = {}): EtapaDaRegua => ({
  name: "Etapa",
  offsetDays: 0,
  active: true,
  channels: { email: true },
  ...over
});

describe("a data não anda um dia por causa do fuso", () => {
  it("conta os dias sem passar por Date", () => {
    expect(diferencaEmDias("2026-08-31", HOJE)).toBe(0);
    expect(diferencaEmDias("2026-08-24", HOJE)).toBe(7);
    expect(diferencaEmDias("2026-09-03", HOJE)).toBe(-3);
  });

  /*
   * O container roda em UTC e a loja vive em UTC-3. Com `new Date(...)` a
   * comparação usaria o dia UTC, e às 23:30 do Brasil a régua acharia que já é
   * o dia seguinte — disparando a cobrança um dia cedo, todo dia, sem nada na
   * tela dizendo por quê.
   */
  it("às 23:30 do Brasil ainda é o dia 30, não o 31", () => {
    /*
     * 02:30 UTC do dia 31 = 23:30 do dia 30 no Brasil.
     *
     * A primeira versão deste helper usava `hoje.getDate()`, que lê o fuso do
     * PROCESSO — em produção, UTC. Ela respondia 0 (como se já fosse dia 31) e
     * a régua dispararia a cobrança um dia cedo, todo dia, entre 21h e a
     * meia-noite. O teste foi escrito antes da correção e falhou; é por isso
     * que a hora aqui é 02:30 UTC e não 12:00.
     */
    expect(diferencaEmDias("2026-08-31", MADRUGADA)).toBe(-1);
    expect(diferencaEmDias("2026-08-30", MADRUGADA)).toBe(0);
  });

  it("a conta não depende do fuso da MÁQUINA que roda o teste", () => {
    // Vale igual num container em UTC e num notebook em UTC-3 — que é
    // exatamente a divergência que derrubou a primeira versão.
    expect(diferencaEmDias("2026-08-30", new Date("2026-08-31T02:59:00Z"))).toBe(0);
    expect(diferencaEmDias("2026-08-30", new Date("2026-08-31T03:01:00Z"))).toBe(1);
  });

  it("data sem formato reconhecido é null, nunca zero", () => {
    // Zero significaria "vence hoje" e dispararia a etapa do dia.
    expect(diferencaEmDias("31/08/2026", HOJE)).toBeNull();
    expect(diferencaEmDias("", HOJE)).toBeNull();
    expect(diferencaEmDias(null, HOJE)).toBeNull();
  });
});

describe("qual etapa vale: a mais avançada ainda não disparada", () => {
  const regua = [
    etapa({ name: "D-3", offsetDays: -3 }),
    etapa({ name: "D0", offsetDays: 0 }),
    etapa({ name: "D+7", offsetDays: 7 }),
    etapa({ name: "D+15", offsetDays: 15 })
  ];

  it("no dia exato pega a etapa daquele dia", () => {
    const r = etapaAplicavel({
      etapas: regua,
      diasDesdeVencimento: 0,
      offsetsJaDisparados: []
    });

    expect(r?.name).toBe("D0");
  });

  /*
   * Esta é a razão de a regra não ser `diff === offsetDays`. Bastou o job não
   * rodar num dia — um deploy, o Redis fora — para a etapa daquele dia nunca
   * mais valer para aquele título.
   */
  it("recupera a etapa do dia perdido em vez de perdê-la para sempre", () => {
    const r = etapaAplicavel({
      etapas: regua,
      diasDesdeVencimento: 1, // o job não rodou no dia 0
      offsetsJaDisparados: [-3]
    });

    expect(r?.name).toBe("D0");
  });

  /*
   * E esta é a razão de não disparar TODAS as elegíveis: uma loja que cadastre
   * um título já vencido há 20 dias receberia as quatro etapas no mesmo
   * minuto, quatro mensagens para o mesmo cliente.
   */
  it("título já vencido há 20 dias recebe UMA cobrança, a mais avançada", () => {
    const r = etapaAplicavel({
      etapas: regua,
      diasDesdeVencimento: 20,
      offsetsJaDisparados: []
    });

    expect(r?.name).toBe("D+15");
  });

  it("não repete a etapa que já saiu", () => {
    const r = etapaAplicavel({
      etapas: regua,
      diasDesdeVencimento: 20,
      offsetsJaDisparados: [15]
    });

    expect(r?.name).toBe("D+7");
  });

  it("com todas já disparadas, não sobra nenhuma", () => {
    const r = etapaAplicavel({
      etapas: regua,
      diasDesdeVencimento: 40,
      offsetsJaDisparados: [-3, 0, 7, 15]
    });

    expect(r).toBeNull();
  });

  it("etapa desligada não vale", () => {
    const r = etapaAplicavel({
      etapas: [etapa({ name: "D0", offsetDays: 0, active: false })],
      diasDesdeVencimento: 0,
      offsetsJaDisparados: []
    });

    expect(r).toBeNull();
  });

  it("etapa sem canal nenhum não vale", () => {
    const r = etapaAplicavel({
      etapas: [etapa({ name: "D0", offsetDays: 0, channels: {} })],
      diasDesdeVencimento: 0,
      offsetsJaDisparados: []
    });

    expect(r).toBeNull();
  });

  it("antes de a primeira etapa vencer, nenhuma vale", () => {
    const r = etapaAplicavel({
      etapas: regua,
      diasDesdeVencimento: -10,
      offsetsJaDisparados: []
    });

    expect(r).toBeNull();
  });
});

describe("decidir um lançamento", () => {
  const base = {
    id: 1,
    type: "receita",
    dueDate: "2026-08-24", // 7 dias vencido em 31/08
    paidAt: null,
    contactId: 10,
    lastChargedAt: null
  };

  const regua = [etapa({ name: "D+7", offsetDays: 7, channels: { email: true } })];

  it("cobra o que está vencido e tem etapa", () => {
    const d = decidirCobranca({
      lancamento: base,
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.cobrar).toBe(true);
    expect(d.etapa?.name).toBe("D+7");
    expect(d.diasDesdeVencimento).toBe(7);
  });

  /*
   * A guarda mais importante do módulo: cobrar quem já pagou manda a pessoa
   * pagar duas vezes, e nenhuma outra falha daqui custa isso.
   */
  it("NUNCA cobra o que já foi pago", () => {
    const d = decidirCobranca({
      lancamento: { ...base, paidAt: "2026-08-25" },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.cobrar).toBe(false);
    expect(d.motivo).toBe("ja_pago");
  });

  it("não cobra despesa", () => {
    const d = decidirCobranca({
      lancamento: { ...base, type: "despesa" },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.motivo).toBe("nao_e_receita");
  });

  /*
   * Medido em 2026-08-31: 0 dos 136 lançamentos tinham cliente vinculado. É
   * hoje o motivo que mais aparece, e por isso é nomeado e não um silêncio —
   * é o número que diz à loja o que fazer.
   */
  it("sem contato não cobra, e o motivo é nomeado", () => {
    const d = decidirCobranca({
      lancamento: { ...base, contactId: null },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.motivo).toBe("sem_contato");
  });

  it("sem vencimento não cobra", () => {
    const d = decidirCobranca({
      lancamento: { ...base, dueDate: null },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.motivo).toBe("sem_vencimento");
  });

  /*
   * A guarda existe para o dia em que a régua é LIGADA. Uma loja que importe o
   * contas a receber histórico mandaria cobrança para gente que já pagou por
   * fora ou nem é mais cliente — e essa mensagem não se desfaz.
   */
  it("não cobra o que venceu há mais tempo que o teto", () => {
    const d = decidirCobranca({
      lancamento: { ...base, dueDate: "2026-01-01" },
      etapas: regua,
      offsetsJaDisparados: [],
      maxDiasDeAtraso: 90,
      hoje: HOJE
    });

    expect(d.cobrar).toBe(false);
    expect(d.motivo).toBe("atraso_demais");
  });

  /*
   * O caso real: o atendente combina o pagamento na conversa e cobra à mão, e
   * horas depois a etapa vence e o job manda outra — duas cobranças do mesmo
   * valor no mesmo dia, a segunda contradizendo o que foi combinado.
   */
  it("não cobra de novo o que saiu nas últimas 24h", () => {
    const d = decidirCobranca({
      lancamento: {
        ...base,
        lastChargedAt: new Date("2026-08-31T06:00:00Z")
      },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.cobrar).toBe(false);
    expect(d.motivo).toBe("cobrado_ha_pouco");
  });

  it("passadas as 24h, volta a poder cobrar", () => {
    const d = decidirCobranca({
      lancamento: {
        ...base,
        lastChargedAt: new Date("2026-08-29T06:00:00Z")
      },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.cobrar).toBe(true);
  });

  it("já pago vence a guarda das 24h — a ordem importa", () => {
    const d = decidirCobranca({
      lancamento: {
        ...base,
        paidAt: "2026-08-30",
        lastChargedAt: new Date("2026-08-31T06:00:00Z")
      },
      etapas: regua,
      offsetsJaDisparados: [],
      hoje: HOJE
    });

    expect(d.motivo).toBe("ja_pago");
  });
});

describe("cobradoHaPouco", () => {
  it("valor ilegível não trava a cobrança", () => {
    // Um `NaN` fazendo a comparação dar `true` bloquearia o lançamento para
    // sempre, e ninguém acharia o motivo.
    expect(cobradoHaPouco("nao é data" as any, HOJE)).toBe(false);
    expect(cobradoHaPouco(null, HOJE)).toBe(false);
  });
});

describe("validar a régua antes de gravar", () => {
  it("aceita a régua sugerida", () => {
    expect(validarEtapas(ETAPAS_SUGERIDAS)).toEqual([]);
  });

  /*
   * Duas etapas no mesmo dia são duas cobranças no mesmo dia para o mesmo
   * cliente — a reclamação mais previsível deste módulo.
   */
  it("recusa duas etapas no mesmo prazo, dizendo qual é a outra", () => {
    const erros = validarEtapas([
      etapa({ name: "A", offsetDays: 7 }),
      etapa({ name: "B", offsetDays: 7 })
    ]);

    expect(erros).toHaveLength(1);
    expect(erros[0]).toContain("mesmo prazo");
    expect(erros[0]).toContain("posição 1");
  });

  it("recusa etapa sem nome e sem canal, e devolve TODOS os erros", () => {
    // Um erro por vez faria a pessoa salvar quatro vezes para achar os quatro.
    const erros = validarEtapas([etapa({ name: "  ", channels: {} })]);

    expect(erros).toHaveLength(2);
  });

  it("recusa prazo que não é inteiro", () => {
    const erros = validarEtapas([etapa({ offsetDays: 1.5 })]);
    expect(erros.join(" ")).toContain("número inteiro");
  });
});

describe("o aviso de template não é erro", () => {
  /*
   * Cobrança é a loja falando primeiro com quem não escreveu, e nas 21
   * conexões desta base (todas `official`) isso quer dizer janela fechada. Sem
   * template, a etapa alcança quase ninguém — e a loja precisa saber disso ANTES
   * de esperar resultado.
   */
  it("avisa quando a etapa manda WhatsApp sem template", () => {
    const avisos = avisosDasEtapas([
      etapa({ name: "D+7", channels: { whatsapp: true } })
    ]);

    expect(avisos).toHaveLength(1);
    expect(avisos[0]).toContain("D+7");
    expect(avisos[0]).toContain("24 horas");
  });

  it("etapa só de e-mail não precisa de template e não é avisada", () => {
    // Recusá-la impediria a configuração mais barata que existe.
    expect(avisosDasEtapas([etapa({ channels: { email: true } })])).toEqual([]);
  });

  it("com template, não avisa", () => {
    const avisos = avisosDasEtapas([
      etapa({ channels: { whatsapp: true }, templateName: "cobranca_atraso" })
    ]);

    expect(avisos).toEqual([]);
  });

  it("etapa desligada não gera aviso", () => {
    const avisos = avisosDasEtapas([
      etapa({ active: false, channels: { whatsapp: true } })
    ]);

    expect(avisos).toEqual([]);
  });
});

describe("a régua sugerida", () => {
  it("não repete prazo", () => {
    const prazos = ETAPAS_SUGERIDAS.map(e => e.offsetDays);
    expect(new Set(prazos).size).toBe(prazos.length);
  });

  /*
   * O lembrete ANTES do vencimento sai só por e-mail, que não custa nada. Se
   * alguém acrescentar SMS ali, a loja passa a pagar segmento para avisar de
   * uma conta que ainda nem venceu.
   */
  it("o lembrete de D-3 não gasta SMS", () => {
    const lembrete = ETAPAS_SUGERIDAS.find(e => e.offsetDays === -3);
    expect(canaisDaEtapa(lembrete as EtapaDaRegua).sms).toBe(false);
  });

  it("todas as sugeridas têm ao menos um canal", () => {
    ETAPAS_SUGERIDAS.forEach(e => {
      const c = canaisDaEtapa(e);
      expect(c.email || c.whatsapp || c.sms).toBe(true);
    });
  });
});
