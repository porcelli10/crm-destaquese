/*
 * O serviço importa `config/auth` (por causa do `state` assinado do OAuth), e
 * aquele módulo aborta na carga se `JWT_SECRET` não estiver no ambiente. Nada
 * aqui assina nem verifica token — mockar é mais honesto do que inventar um
 * segredo em variável de ambiente só para o teste subir.
 */
jest.mock("../../../config/auth", () => ({
  __esModule: true,
  default: {
    secret: "segredo-de-teste",
    expiresIn: "1d",
    refreshSecret: "refresh-de-teste",
    refreshExpiresIn: "7d"
  }
}));

// Model mockado por factory (não carrega o Sequelize real / sem banco).
jest.mock("../../../models/GoogleCredential", () => ({
  __esModule: true,
  default: { findOne: jest.fn() }
}));

// O cliente HTTP do Google é o limite deste teste: o que interessa aqui é QUAL
// chamada sai e com quais argumentos, não o que a Google faz com ela.
jest.mock("../googleCalendarApi", () => ({
  __esModule: true,
  criarEvento: jest.fn(),
  atualizarEvento: jest.fn(),
  apagarEvento: jest.fn(),
  listarAgendas: jest.fn(),
  listarEventos: jest.fn(),
  renovarAccessToken: jest.fn(),
  trocarCodigoPorTokens: jest.fn(),
  buscarEmailDaConta: jest.fn(),
  montarUrlDeConsentimento: jest.fn(),
  credenciaisConfiguradas: jest.fn(() => true)
}));

import GoogleCredential from "../../../models/GoogleCredential";
import {
  ApagarCompromissoService,
  AtualizarCompromissoService,
  CriarCompromissoService,
  StatusGoogleCalendarService
} from "../GoogleCalendarService";
import {
  apagarEvento,
  atualizarEvento,
  criarEvento,
  listarAgendas
} from "../googleCalendarApi";
import { ESCOPO_DE_ESCRITA } from "../../../helpers/compromissoDoGoogle";

const mock = (fn: any) => fn as jest.Mock;

const EMPRESA = 7;
const AGENDA = "b805611d@group.calendar.google.com";

const COM_ESCRITA = `email ${ESCOPO_DE_ESCRITA} https://www.googleapis.com/auth/calendar.calendarlist.readonly openid`;
const SO_LEITURA =
  "email https://www.googleapis.com/auth/calendar.readonly https://www.googleapis.com/auth/userinfo.email openid";

const DADOS = {
  titulo: "Diagnóstico — Carlos",
  inicio: "2026-08-21T14:30",
  fim: "2026-08-21T15:00",
  local: null,
  descricao: "Trazer o aparelho"
};

const credencial = (extra: Record<string, any> = {}) => {
  const linha: any = {
    companyId: EMPRESA,
    calendarId: AGENDA,
    calendarTimeZone: "America/Sao_Paulo",
    scopes: COM_ESCRITA,
    refreshToken: "rt",
    accessToken: "at",
    // Bem no futuro: o token vale, então `tokenValido` não tenta renovar.
    expiresAt: new Date(Date.now() + 3600 * 1000),
    googleEmail: "destaqueseapi@gmail.com",
    createdAt: new Date(),
    ...extra
  };
  linha.update = jest.fn(async (campos: any) => Object.assign(linha, campos));
  return linha;
};

const erroDe = async (fn: () => Promise<unknown>): Promise<any> => {
  try {
    await fn();
    return null;
  } catch (e) {
    return e;
  }
};

beforeEach(() => {
  jest.clearAllMocks();
  mock(criarEvento).mockResolvedValue({ id: "evt-1", title: DADOS.titulo });
  mock(atualizarEvento).mockResolvedValue({ id: "evt-1", title: DADOS.titulo });
});

describe("a permissão é conferida antes de falar com o Google", () => {
  it("conexão só de leitura não tenta criar, e diz que é para reconectar", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(
      credencial({ scopes: SO_LEITURA })
    );

    const erro = await erroDe(() =>
      CriarCompromissoService(EMPRESA, DADOS, "Ana")
    );

    expect(erro).not.toBeNull();
    expect(erro.message).toMatch(/Reconecte a agenda/);
    // O ponto do teste: nenhuma ida à rede para descobrir o que já estava no
    // banco.
    expect(criarEvento).not.toHaveBeenCalled();
  });

  it("escopo desconhecido (conexão antiga) também não escreve", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(
      credencial({ scopes: null })
    );

    const erro = await erroDe(() =>
      CriarCompromissoService(EMPRESA, DADOS, "Ana")
    );

    expect(erro.message).toMatch(/Reconecte a agenda/);
    expect(criarEvento).not.toHaveBeenCalled();
  });

  it("apagar também exige escrita", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(
      credencial({ scopes: SO_LEITURA })
    );

    expect(
      await erroDe(() => ApagarCompromissoService(EMPRESA, "evt-1"))
    ).not.toBeNull();
    expect(apagarEvento).not.toHaveBeenCalled();
  });

  it("sem agenda conectada, a mensagem é essa e não um 500", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(null);

    const erro = await erroDe(() =>
      CriarCompromissoService(EMPRESA, DADOS, "Ana")
    );

    expect(erro.message).toMatch(/Nenhuma agenda do Google conectada/);
  });
});

describe("o compromisso vai para a agenda DA EMPRESA, no fuso DELA", () => {
  it("usa o calendarId e o fuso guardados, sem consultar a lista de agendas", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(credencial());

    await CriarCompromissoService(EMPRESA, DADOS, "Ana");

    const [, calendarId, evento] = mock(criarEvento).mock.calls[0];
    expect(calendarId).toBe(AGENDA);
    expect(evento.start).toEqual({
      dateTime: "2026-08-21T14:30:00",
      timeZone: "America/Sao_Paulo"
    });
    expect(listarAgendas).not.toHaveBeenCalled();
  });

  it("o fuso de Cuiabá não vira São Paulo no caminho", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(
      credencial({ calendarTimeZone: "America/Cuiaba" })
    );

    await CriarCompromissoService(EMPRESA, DADOS, "Ana");

    const [, , evento] = mock(criarEvento).mock.calls[0];
    expect(evento.start.timeZone).toBe("America/Cuiaba");
    expect(evento.start.dateTime).toBe("2026-08-21T14:30:00");
  });

  it("quem marcou fica escrito na descrição", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(credencial());

    await CriarCompromissoService(EMPRESA, DADOS, "Nathalye Alves");

    const [, , evento] = mock(criarEvento).mock.calls[0];
    expect(evento.description).toBe(
      "Trazer o aparelho\n\n— Marcado por Nathalye Alves, pelo CRM"
    );
  });
});

describe("conexão antiga, sem fuso guardado", () => {
  it("descobre o fuso e GRAVA, para a próxima não pagar a chamada", async () => {
    const linha = credencial({ calendarTimeZone: null });
    mock(GoogleCredential.findOne).mockResolvedValue(linha);
    mock(listarAgendas).mockResolvedValue([
      {
        id: AGENDA,
        nome: "Luiz - Jacell Smart",
        principal: false,
        papel: "owner",
        podeEscrever: true,
        fusoHorario: "America/Boa_Vista"
      }
    ]);

    await CriarCompromissoService(EMPRESA, DADOS, "Ana");

    expect(linha.update).toHaveBeenCalledWith({
      calendarTimeZone: "America/Boa_Vista"
    });
    const [, , evento] = mock(criarEvento).mock.calls[0];
    expect(evento.start.timeZone).toBe("America/Boa_Vista");
  });

  it("agenda que a conta só consegue LER é recusada com o motivo certo", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(
      credencial({ calendarTimeZone: null })
    );
    mock(listarAgendas).mockResolvedValue([
      {
        id: AGENDA,
        nome: "Agenda compartilhada",
        principal: false,
        papel: "reader",
        podeEscrever: false,
        fusoHorario: "America/Sao_Paulo"
      }
    ]);

    const erro = await erroDe(() =>
      CriarCompromissoService(EMPRESA, DADOS, "Ana")
    );

    expect(erro.message).toMatch(/só consegue LER/);
    expect(criarEvento).not.toHaveBeenCalled();
  });
});

describe("editar", () => {
  it("passa o id do evento adiante e reusa a mesma montagem", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(credencial());

    await AtualizarCompromissoService(
      EMPRESA,
      "evt-9",
      { ...DADOS, titulo: "Retorno — Carlos" },
      "Ana"
    );

    const [, calendarId, eventId, evento] = mock(atualizarEvento).mock.calls[0];
    expect(calendarId).toBe(AGENDA);
    expect(eventId).toBe("evt-9");
    expect(evento.summary).toBe("Retorno — Carlos");
  });

  it("editar de novo não empilha uma segunda assinatura", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(credencial());

    await AtualizarCompromissoService(
      EMPRESA,
      "evt-9",
      {
        ...DADOS,
        // É o que a tela devolve quando o usuário não mexe na descrição que
        // veio do Google.
        descricao: "Trazer o aparelho\n\n— Marcado por Ana, pelo CRM"
      },
      "Ana"
    );

    const [, , , evento] = mock(atualizarEvento).mock.calls[0];
    expect(evento.description.match(/Marcado por/g)).toHaveLength(1);
  });
});

describe("status", () => {
  it("não deixa escapar os escopos nem o refresh token", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(credencial());

    const status: any = await StatusGoogleCalendarService(EMPRESA);

    expect(status.podeMarcarCompromisso).toBe(true);
    expect(status.refreshToken).toBeUndefined();
    expect(status.accessToken).toBeUndefined();
    expect(status.scopes).toBeUndefined();
  });

  it("conexão de leitura se declara incapaz de marcar", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(
      credencial({ scopes: SO_LEITURA })
    );

    const status = await StatusGoogleCalendarService(EMPRESA);

    expect(status.conectado).toBe(true);
    expect(status.podeMarcarCompromisso).toBe(false);
  });
});
