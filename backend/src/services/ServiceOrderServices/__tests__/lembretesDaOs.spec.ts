import {
  faltasNaEntrada,
  alertasDaEquipe,
  diasUteisDesde,
  proximoDiaUtil,
  LEMBRETES_PADRAO,
  LembretesConfig,
  casasDaRetirada,
  casasDoOrcamento,
  decidirLembrete,
  diasCorridos,
  ehDiaUtil,
  entradaNoStatus,
  parseLembretesConfig
} from "../lembretesDaOs";

// 2026-12-07 é segunda-feira; 12:00 no Brasil = 15:00 UTC.
const SEG = Date.parse("2026-12-07T15:00:00Z");
const UM_DIA = 24 * 60 * 60 * 1000;
const ATIVADO = "2026-11-30T12:00:00.000Z";

const ligada = (parcial: Partial<LembretesConfig> = {}): LembretesConfig => ({
  ...LEMBRETES_PADRAO,
  orcamento: { ...LEMBRETES_PADRAO.orcamento, enabled: true },
  retirada: { ...LEMBRETES_PADRAO.retirada, enabled: true },
  abandono: { ...LEMBRETES_PADRAO.abandono, enabled: true },
  ativadoEm: ATIVADO,
  ...parcial
});

const historico = (status: string, at: string) => JSON.stringify([{ status: "aberto", at: "2026-11-01T10:00:00Z" }, { status, at }]);

describe("parseLembretesConfig", () => {
  it("lixo ou vazio dá o padrão desligado", () => {
    const c = parseLembretesConfig("{oops");
    expect(c.orcamento.enabled).toBe(false);
    expect(c.orcamento.dias).toEqual([7, 15]);
    expect(c.retirada.cadaDias).toBe(7);
    expect(c.abandono.dias).toBe(90);
    expect(c.ativadoEm).toBeNull();
  });

  it("dias do orçamento: ordena, tira repetido e fora da faixa", () => {
    const c = parseLembretesConfig(JSON.stringify({ orcamento: { enabled: true, dias: [15, 7, 7, 0, 999] } }));
    expect(c.orcamento.dias).toEqual([7, 15]);
  });

  it("template sem nome vira null; variável desconhecida sai", () => {
    const c = parseLembretesConfig(
      JSON.stringify({ retirada: { template: { name: "x", variables: ["cliente", "nada", "retirada_ate"] } }, orcamento: { template: { name: " " } } })
    );
    expect(c.retirada.template).toEqual({ name: "x", languageCode: "pt_BR", variables: ["cliente", "retirada_ate"] });
    expect(c.orcamento.template).toBeNull();
  });

  it("abandono não aceita prazo curto demais", () => {
    expect(parseLembretesConfig(JSON.stringify({ abandono: { dias: 3 } })).abandono.dias).toBe(90);
  });

  it("previsão na agenda Google: desligada por padrão, só `true` liga", () => {
    expect(LEMBRETES_PADRAO.equipe.agendaDaPrevisao).toBe(false);
    expect(parseLembretesConfig(null).equipe.agendaDaPrevisao).toBe(false);
    expect(parseLembretesConfig(JSON.stringify({ equipe: { agendaDaPrevisao: "sim" } })).equipe.agendaDaPrevisao).toBe(false);
    expect(parseLembretesConfig(JSON.stringify({ equipe: { agendaDaPrevisao: true } })).equipe.agendaDaPrevisao).toBe(true);
  });

  it("ligar a agenda não mexe nas outras regras da equipe", () => {
    const c = parseLembretesConfig(JSON.stringify({ equipe: { agendaDaPrevisao: true } }));
    expect(c.equipe.alertaVespera).toBe(false);
    expect(c.equipe.exigirPrazoAoAprovar).toBe(false);
    expect(c.equipe.diasUteisOrcamento).toBe(2);
  });
});

describe("contagem de dias e casas", () => {
  it("dias corridos pelo dia civil do Brasil", () => {
    // 30/11 23:30 BR (01/12 02:30 UTC) → 07/12: 7 dias
    expect(diasCorridos("2026-12-01T02:30:00Z", SEG)).toBe(7);
    expect(diasCorridos(null, SEG)).toBeNull();
  });

  it("orçamento [7, 15] repetindo a cada 7", () => {
    const r = { dias: [7, 15], repetirCadaDias: 7 };
    expect([0, 6, 7, 14, 15, 21, 22, 29].map(d => casasDoOrcamento(d, r))).toEqual([0, 0, 1, 1, 2, 2, 3, 4]);
  });

  it("orçamento sem repetir para na última casa", () => {
    expect(casasDoOrcamento(60, { dias: [7, 15], repetirCadaDias: 0 })).toBe(2);
  });

  it("retirada a cada 7, nunca no dia do abandono", () => {
    expect([6, 7, 13, 14, 84, 89].map(d => casasDaRetirada(d, 7, 90))).toEqual([0, 1, 1, 2, 12, 12]);
    expect(casasDaRetirada(91, 7, null)).toBe(13);
  });

  it("dia útil é seg–sex no fuso do Brasil", () => {
    expect(ehDiaUtil(SEG)).toBe(true);
    expect(ehDiaUtil(SEG - 2 * UM_DIA)).toBe(false); // sábado
    // domingo 23:30 BR = segunda 02:30 UTC: ainda domingo
    expect(ehDiaUtil(Date.parse("2026-12-07T02:30:00Z"))).toBe(false);
  });

  it("entrada no status é a ÚLTIMA vez que ele foi atingido", () => {
    const h = JSON.stringify([
      { status: "orcamento", at: "2026-11-01T10:00:00Z" },
      { status: "aberto", at: "2026-11-02T10:00:00Z" },
      { status: "orcamento", at: "2026-11-05T10:00:00Z" }
    ]);
    expect(entradaNoStatus(h, "orcamento")?.toISOString()).toBe("2026-11-05T10:00:00.000Z");
    expect(entradaNoStatus("lixo", "orcamento")).toBeNull();
  });
});

describe("decidirLembrete", () => {
  it("régua nunca ligada: nada", () => {
    const d = decidirLembrete({ status: "orcamento", statusHistory: historico("orcamento", "2026-11-30T13:00:00Z") }, { ...ligada(), ativadoEm: null }, SEG);
    expect(d.acao).toBe("nada");
  });

  it("orçamento enviado há 7 dias: 1º lembrete", () => {
    const d = decidirLembrete({ status: "orcamento", statusHistory: historico("orcamento", "2026-11-30T13:00:00Z"), lembretesEnviados: 0, totalValue: 420 }, ligada(), SEG);
    expect(d).toEqual({ acao: "lembrar", casas: 1, dias: 7 });
  });

  it("a mesma casa não sai duas vezes", () => {
    const d = decidirLembrete({ status: "orcamento", statusHistory: historico("orcamento", "2026-11-30T13:00:00Z"), lembretesEnviados: 1, totalValue: 420 }, ligada(), SEG);
    expect(d.acao).toBe("nada");
  });

  it("orçamento anterior à régua não entra (passivo migrado)", () => {
    const d = decidirLembrete({ status: "orcamento", statusHistory: historico("orcamento", "2026-10-01T13:00:00Z") }, ligada(), SEG);
    expect(d).toEqual({ acao: "nada", motivo: "orçamento anterior à régua" });
  });

  it("job parado: atraso vira UM lembrete e pula para a casa atual", () => {
    const d = decidirLembrete(
      { status: "orcamento", statusHistory: historico("orcamento", "2026-12-01T13:00:00Z"), lembretesEnviados: 0, totalValue: "420.00" },
      ligada(),
      SEG + 22 * UM_DIA
    );
    expect(d).toEqual({ acao: "lembrar", casas: 3, dias: 28 });
  });

  it("pronta há 7 dias sem retirada: lembrete de retirada", () => {
    const d = decidirLembrete({ status: "concluido", closedAt: "2026-11-30T13:00:00Z", lembretesEnviados: 0 }, ligada(), SEG);
    expect(d).toEqual({ acao: "lembrar", casas: 1, dias: 7 });
  });

  it("retirada marcada ou concluída antes da régua: nada", () => {
    expect(decidirLembrete({ status: "concluido", closedAt: "2026-11-30T13:00:00Z", retiradoEm: "2026-12-01T10:00:00Z" }, ligada(), SEG).acao).toBe("nada");
    expect(decidirLembrete({ status: "concluido", closedAt: "2026-11-29T13:00:00Z" }, ligada(), SEG).acao).toBe("nada");
  });

  it("90 dias pronta: abandona (e não lembra mais)", () => {
    const d = decidirLembrete({ status: "concluido", closedAt: "2026-11-30T13:00:00Z", lembretesEnviados: 12 }, ligada(), Date.parse("2027-02-28T15:00:00Z"));
    expect(d).toEqual({ acao: "abandonar", dias: 90 });
    expect(decidirLembrete({ status: "concluido", closedAt: "2026-11-30T13:00:00Z", abandonadoEm: "2027-02-28T15:00:00Z" }, ligada(), Date.parse("2027-03-10T15:00:00Z")).acao).toBe("nada");
  });

  it("abandono desligado: segue lembrando depois dos 90", () => {
    const c = ligada({ abandono: { enabled: false, dias: 90 } });
    const d = decidirLembrete({ status: "concluido", closedAt: "2026-11-30T13:00:00Z", lembretesEnviados: 12 }, c, Date.parse("2027-03-01T15:00:00Z"));
    expect(d).toEqual({ acao: "lembrar", casas: 13, dias: 91 });
  });

  it("regra desligada não lembra; outros status ficam fora", () => {
    const c = ligada({ orcamento: { ...LEMBRETES_PADRAO.orcamento, enabled: false } });
    expect(decidirLembrete({ status: "orcamento", statusHistory: historico("orcamento", "2026-11-30T13:00:00Z") }, c, SEG).acao).toBe("nada");
    expect(decidirLembrete({ status: "aprovado" }, ligada(), SEG).acao).toBe("nada");
  });
});

describe("alertas da equipe", () => {
  const SEX = Date.parse("2026-12-04T15:00:00Z"); // sexta 12:00 BR
  const comEquipe = (eq: any = {}): LembretesConfig => ({
    ...LEMBRETES_PADRAO,
    equipe: { ...LEMBRETES_PADRAO.equipe, alertaVespera: true, alertaOrcamentoAtrasado: true, ...eq },
    ativadoEm: ATIVADO
  });

  it("próximo dia útil: sexta → segunda", () => {
    expect(proximoDiaUtil(SEX)).toBe("2026-12-07");
    expect(proximoDiaUtil(SEG)).toBe("2026-12-08");
  });

  it("dias úteis desde: aberta na segunda, na quarta conta 2; fim de semana não conta", () => {
    expect(diasUteisDesde("2026-11-30T13:00:00Z", Date.parse("2026-12-02T15:00:00Z"))).toBe(2);
    expect(diasUteisDesde("2026-12-04T13:00:00Z", SEG)).toBe(1);
  });

  it("véspera: prazo no próximo dia útil e O.S. em andamento", () => {
    const os = { status: "aprovado", deliveryForecast: new Date("2026-12-07T00:00:00Z") };
    expect(alertasDaEquipe(os, comEquipe(), SEX)).toEqual([{ tipo: "vespera", prazo: "2026-12-07" }]);
  });

  it("véspera: já alertado para esse prazo, ou concluída, não repete", () => {
    expect(alertasDaEquipe({ status: "aprovado", deliveryForecast: "2026-12-07T00:00:00Z", alertaPrazoPara: "2026-12-07" }, comEquipe(), SEX)).toEqual([]);
    expect(alertasDaEquipe({ status: "concluido", deliveryForecast: "2026-12-07T00:00:00Z" }, comEquipe(), SEX)).toEqual([]);
  });

  it("orçamento atrasado: mais de 2 dias úteis em aberto/avaliação, depois da régua, uma vez", () => {
    const os = { status: "avaliacao", openedAt: "2026-12-01T13:00:00Z" };
    expect(alertasDaEquipe(os, comEquipe(), SEX)).toEqual([{ tipo: "orcamento_atrasado", diasUteis: 3 }]);
    expect(alertasDaEquipe({ ...os, alertaOrcamentoEm: "2026-12-04T10:00:00Z" }, comEquipe(), SEX)).toEqual([]);
    expect(alertasDaEquipe({ status: "avaliacao", openedAt: "2026-11-02T13:00:00Z" }, comEquipe(), SEX)).toEqual([]);
    expect(alertasDaEquipe({ status: "avaliacao", openedAt: "2026-12-02T13:00:00Z" }, comEquipe(), SEX)).toEqual([]);
  });

  it("desligados: nada", () => {
    const c = comEquipe({ alertaVespera: false, alertaOrcamentoAtrasado: false });
    expect(alertasDaEquipe({ status: "avaliacao", openedAt: "2026-12-01T13:00:00Z", deliveryForecast: "2026-12-07T00:00:00Z" }, c, SEX)).toEqual([]);
  });
});

describe("faltasNaEntrada", () => {
  it("lista o que falta", () => {
    expect(faltasNaEntrada({})).toEqual(["telefone do cliente", "marca ou modelo do equipamento", "defeito relatado", "fotos de entrada"]);
  });
  it("completa: nada falta (fotos como texto JSON, como o modal manda)", () => {
    expect(
      faltasNaEntrada({ customerPhone: "(31) 99999-1234", model: "R6", reportedIssue: "não liga", entryPhotos: JSON.stringify(["a.jpg"]) })
    ).toEqual([]);
  });
  it("fotos vazias ou lixo contam como falta", () => {
    expect(faltasNaEntrada({ customerPhone: "31999991234", brand: "Canon", reportedIssue: "x", entryPhotos: "[]" })).toEqual(["fotos de entrada"]);
    expect(faltasNaEntrada({ customerPhone: "31999991234", brand: "Canon", reportedIssue: "x", entryPhotos: "{" })).toEqual(["fotos de entrada"]);
  });
});

describe("orçamento sem valor", () => {
  it("total zero ou vazio: não lembra (diria R$ 0,00)", () => {
    const base = { status: "orcamento", statusHistory: historico("orcamento", "2026-11-30T13:00:00Z"), lembretesEnviados: 0 };
    expect(decidirLembrete({ ...base, totalValue: 0 }, ligada(), SEG)).toEqual({ acao: "nada", motivo: "orçamento sem valor" });
    expect(decidirLembrete({ ...base, totalValue: null }, ligada(), SEG).acao).toBe("nada");
    expect(decidirLembrete({ ...base, totalValue: "0.00" }, ligada(), SEG).acao).toBe("nada");
  });
});

describe("variáveis da O.S. no lembrete (valoresDaOs)", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { valoresDaOs, suavizarMaiusculas, primeiroNome } = require("../valoresDaOs");

  it("maiúsculas de sistema antigo viram texto normal; misto fica como está", () => {
    expect(suavizarMaiusculas("CAMERA NIKON D750")).toBe("Camera Nikon D750");
    expect(suavizarMaiusculas("iPhone 13")).toBe("iPhone 13");
    expect(suavizarMaiusculas("canon 6d")).toBe("canon 6d");
    expect(suavizarMaiusculas("")).toBe("");
  });

  it("primeiro nome com inicial maiúscula", () => {
    expect(primeiroNome("RAPHAEL NEGRI MORDENTE")).toBe("Raphael");
    expect(primeiroNome("  maria souza")).toBe("Maria");
    expect(primeiroNome("")).toBe("");
  });

  it("O.S. real da Rapha Tech (1079)", () => {
    const v = valoresDaOs({
      number: 1079,
      customerName: "RAPHAEL NEGRI MORDENTE",
      equipmentType: "CAMERA",
      brand: "NIKON",
      model: "D750",
      totalValue: "420.00",
      status: "orcamento",
      closedAt: new Date("2026-11-30T15:00:00Z")
    } as any);
    expect(v.primeiro_nome).toBe("Raphael");
    expect(v.cliente).toBe("Raphael Negri Mordente");
    expect(v.equipamento).toBe("Camera Nikon D750");
    expect(v.numero).toBe("1079");
    expect(v.total.replace(/\s/g, " ")).toBe("R$ 420,00");
    expect(v.retirada_ate).toBe("28/02/2027");
  });
});

describe("formatarDiaGravado (previsão gravada à meia-noite UTC)", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { formatarDiaGravado, valoresDaOs } = require("../valoresDaOs");
  it("meia-noite UTC é o dia do calendário, não o dia anterior no Brasil", () => {
    expect(formatarDiaGravado(new Date("2026-12-03T00:00:00.000Z"))).toBe("03/12/2026");
    expect(formatarDiaGravado("2026-12-03T00:00:00.000Z")).toBe("03/12/2026");
    expect(formatarDiaGravado(null)).toBeNull();
    expect(valoresDaOs({ deliveryForecast: new Date("2026-12-03T00:00:00Z") } as any).previsao).toBe("03/12/2026");
  });
});

describe("horário do compromisso da agenda", () => {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { horaValida, parseLembretesConfig: parse } = require("../lembretesDaOs");
  it("normaliza e recusa o que passaria do dia", () => {
    expect(horaValida("9:05")).toBe("09:05");
    expect(horaValida("22:59")).toBe("22:59");
    expect(horaValida("23:00")).toBeNull();
    expect(horaValida("lixo")).toBeNull();
  });
  it("padrão 09:00; inválido volta ao padrão", () => {
    expect(parse("{}").equipe.agendaHora).toBe("09:00");
    expect(parse(JSON.stringify({ equipe: { agendaHora: "14:30" } })).equipe.agendaHora).toBe("14:30");
    expect(parse(JSON.stringify({ equipe: { agendaHora: "25:00" } })).equipe.agendaHora).toBe("09:00");
  });
});
