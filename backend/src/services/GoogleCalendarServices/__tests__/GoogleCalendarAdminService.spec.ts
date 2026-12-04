/*
 * A tela central da Empresa 1 (2026-12-04): as empresas conectadas e a agenda
 * de cada uma, e a gravação do NOME da agenda no ato da escolha — é ele que a
 * aba Agendamentos mostra sem reabrir a lista das 80 agendas da conta.
 *
 * Mesmos motivos de mock do CompromissoDoGoogleService: `config/auth` aborta na
 * carga sem JWT_SECRET, e os models carregam o Sequelize real.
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

jest.mock("../../../models/GoogleCredential", () => ({
  __esModule: true,
  default: {
    findOne: jest.fn(),
    findAll: jest.fn(),
    create: jest.fn(),
    destroy: jest.fn()
  }
}));

jest.mock("../../../models/Company", () => ({
  __esModule: true,
  default: { findAll: jest.fn(async () => []), findByPk: jest.fn() }
}));

jest.mock("../googleCalendarApi", () => ({
  __esModule: true,
  listarAgendas: jest.fn(),
  credenciaisConfiguradas: jest.fn(() => true)
}));

jest.mock("../tokenDoGoogle", () => ({
  __esModule: true,
  tokenValido: jest.fn(async () => "access-token")
}));

import GoogleCredential from "../../../models/GoogleCredential";
import Company from "../../../models/Company";
import {
  AdminEscolherAgendaService,
  AdminListarAgendasService,
  EscolherAgendaService,
  ListarEmpresasComAgendaService
} from "../GoogleCalendarService";
import { listarAgendas } from "../googleCalendarApi";
import { ESCOPO_DE_ESCRITA } from "../../../helpers/compromissoDoGoogle";

const mock = (fn: any) => fn as jest.Mock;

const COM_ESCRITA = `email ${ESCOPO_DE_ESCRITA} openid`;
const SO_LEITURA =
  "email https://www.googleapis.com/auth/calendar.readonly openid";

const AGENDAS = [
  {
    id: "varejo@group.calendar.google.com",
    nome: "Richardson - Ritech",
    principal: false,
    papel: "writer",
    podeEscrever: true,
    fusoHorario: "America/Sao_Paulo"
  },
  {
    id: "primary",
    nome: "destaqueseapi",
    principal: true,
    papel: "owner",
    podeEscrever: true,
    fusoHorario: "America/Sao_Paulo"
  }
];

beforeEach(() => {
  jest.clearAllMocks();
  mock(Company.findAll).mockResolvedValue([]);
});

describe("ListarEmpresasComAgendaService", () => {
  it("mapeia cada empresa com a agenda que ela usa hoje", async () => {
    mock(GoogleCredential.findAll).mockResolvedValue([
      {
        companyId: 21,
        company: { id: 21, name: "Richardson - Ritech" },
        googleEmail: "destaqueseapi@gmail.com",
        calendarId: "varejo@group.calendar.google.com",
        calendarName: "Richardson - Ritech",
        scopes: COM_ESCRITA
      },
      {
        companyId: 9,
        company: { id: 9, name: "Igor - IBTECH" },
        googleEmail: "destaqueseapi@gmail.com",
        calendarId: "primary",
        calendarName: null,
        scopes: SO_LEITURA
      }
    ]);

    const empresas = await ListarEmpresasComAgendaService();

    // Ordenadas pelo nome da empresa.
    expect(empresas).toEqual([
      {
        companyId: 9,
        companyName: "Igor - IBTECH",
        conectada: true,
        email: "destaqueseapi@gmail.com",
        calendarId: "primary",
        calendarNome: null,
        // Sem o escopo de escrita: lê, mas não marca.
        podeMarcarCompromisso: false
      },
      {
        companyId: 21,
        companyName: "Richardson - Ritech",
        conectada: true,
        email: "destaqueseapi@gmail.com",
        calendarId: "varejo@group.calendar.google.com",
        calendarNome: "Richardson - Ritech",
        podeMarcarCompromisso: true
      }
    ]);
  });

  it("não quebra quando a empresa do include não veio", async () => {
    mock(GoogleCredential.findAll).mockResolvedValue([
      {
        companyId: 5,
        company: null,
        googleEmail: null,
        calendarId: null,
        calendarName: null,
        scopes: null
      }
    ]);

    const [empresa] = await ListarEmpresasComAgendaService();

    expect(empresa.companyName).toBe("Empresa 5");
    expect(empresa.email).toBeNull();
    expect(empresa.calendarNome).toBeNull();
    expect(empresa.podeMarcarCompromisso).toBe(false);
  });
});

describe("ListarEmpresasComAgendaService — nome que faltava", () => {
  it("busca o nome uma vez por conta e grava na credencial", async () => {
    const semNomeA: any = {
      companyId: 21,
      company: { id: 21, name: "Richardson - Ritech" },
      googleEmail: "destaqueseapi@gmail.com",
      calendarId: "varejo@group.calendar.google.com",
      calendarName: null,
      scopes: COM_ESCRITA
    };
    semNomeA.update = jest.fn(async (campos: any) => Object.assign(semNomeA, campos));
    const semNomeB: any = {
      companyId: 9,
      company: { id: 9, name: "Igor - IBTECH" },
      googleEmail: "destaqueseapi@gmail.com",
      calendarId: "primary",
      calendarName: null,
      scopes: COM_ESCRITA
    };
    semNomeB.update = jest.fn(async (campos: any) => Object.assign(semNomeB, campos));
    const removida: any = {
      companyId: 7,
      company: { id: 7, name: "Jacell" },
      googleEmail: "destaqueseapi@gmail.com",
      calendarId: "apagada@group.calendar.google.com",
      calendarName: null,
      scopes: COM_ESCRITA,
      update: jest.fn()
    };
    mock(GoogleCredential.findAll).mockResolvedValue([semNomeA, semNomeB, removida]);
    mock(listarAgendas).mockResolvedValue(AGENDAS);

    const empresas = await ListarEmpresasComAgendaService();

    // Mesma conta: uma ida só ao Google.
    expect(listarAgendas).toHaveBeenCalledTimes(1);
    expect(semNomeA.update).toHaveBeenCalledWith({ calendarName: "Richardson - Ritech" });
    expect(semNomeB.update).toHaveBeenCalledWith({ calendarName: "destaqueseapi" });
    // Agenda que a conta não enxerga mais: nada é inventado.
    expect(removida.update).not.toHaveBeenCalled();
    // Ordenadas pelo nome: Igor, Jacell, Richardson.
    expect(empresas.map(e => e.calendarNome)).toEqual([
      "destaqueseapi",
      null,
      "Richardson - Ritech"
    ]);
  });

  it("falha do Google não derruba a lista", async () => {
    mock(GoogleCredential.findAll).mockResolvedValue([
      {
        companyId: 21,
        company: { id: 21, name: "Richardson - Ritech" },
        googleEmail: "destaqueseapi@gmail.com",
        calendarId: "varejo@group.calendar.google.com",
        calendarName: null,
        scopes: COM_ESCRITA,
        update: jest.fn()
      }
    ]);
    mock(listarAgendas).mockRejectedValue(new Error("invalid_grant"));

    const [empresa] = await ListarEmpresasComAgendaService();

    expect(empresa.calendarNome).toBeNull();
    expect(empresa.calendarId).toBe("varejo@group.calendar.google.com");
  });
});

describe("Empresas sem conexão", () => {
  const referencia: any = {
    companyId: 21,
    googleEmail: "destaqueseapi@gmail.com",
    refreshToken: "refresh-compartilhado",
    scopes: COM_ESCRITA,
    updatedAt: new Date("2026-12-01"),
    calendarId: "varejo@group.calendar.google.com",
    calendarName: "Richardson - Ritech",
    company: { id: 21, name: "Richardson - Ritech" }
  };

  it("lista toda empresa ativa, marcando quem não conectou", async () => {
    mock(GoogleCredential.findAll).mockResolvedValue([referencia]);
    mock(Company.findAll).mockResolvedValue([
      { id: 21, name: "Richardson - Ritech" },
      { id: 40, name: "Ana - Nova Loja" }
    ]);

    const empresas = await ListarEmpresasComAgendaService();

    expect(empresas.map(e => [e.companyName, e.conectada])).toEqual([
      ["Ana - Nova Loja", false],
      ["Richardson - Ritech", true]
    ]);
    expect(empresas[0].calendarId).toBeNull();
  });

  it("sem conexão própria, lista as agendas da conta compartilhada", async () => {
    mock(GoogleCredential.findOne).mockResolvedValue(null);
    mock(GoogleCredential.findAll).mockResolvedValue([referencia]);
    mock(listarAgendas).mockResolvedValue(AGENDAS);

    const agendas = await AdminListarAgendasService(40);

    expect(agendas).toBe(AGENDAS);
  });

  it("escolher cria a conexão com a autorização compartilhada", async () => {
    const criada: any = { companyId: 40, calendarId: "primary" };
    criada.update = jest.fn(async (campos: any) => Object.assign(criada, campos));
    mock(Company.findByPk).mockResolvedValue({ id: 40 });
    mock(GoogleCredential.findOne)
      .mockResolvedValueOnce(null) // a própria, antes de criar
      .mockResolvedValue(criada); // dentro do EscolherAgendaService e do status
    mock(GoogleCredential.findAll).mockResolvedValue([referencia]);
    mock(listarAgendas).mockResolvedValue(AGENDAS);

    await AdminEscolherAgendaService(40, "varejo@group.calendar.google.com");

    expect(GoogleCredential.create).toHaveBeenCalledWith({
      companyId: 40,
      googleEmail: "destaqueseapi@gmail.com",
      refreshToken: "refresh-compartilhado",
      scopes: COM_ESCRITA,
      calendarId: "primary"
    });
    expect(criada.update).toHaveBeenCalledWith(
      expect.objectContaining({
        calendarId: "varejo@group.calendar.google.com",
        calendarName: "Richardson - Ritech"
      })
    );
  });

  it("agenda inválida desfaz a conexão recém-criada", async () => {
    const criada: any = { companyId: 40, update: jest.fn() };
    mock(Company.findByPk).mockResolvedValue({ id: 40 });
    mock(GoogleCredential.findOne)
      .mockResolvedValueOnce(null)
      .mockResolvedValue(criada);
    mock(GoogleCredential.findAll).mockResolvedValue([referencia]);
    mock(listarAgendas).mockResolvedValue(AGENDAS);

    const erro = await AdminEscolherAgendaService(40, "nao-existe").catch(e => e);

    expect(erro.statusCode).toBe(400);
    expect(GoogleCredential.destroy).toHaveBeenCalledWith({
      where: { companyId: 40 }
    });
  });
});

describe("EscolherAgendaService", () => {
  it("grava o NOME da agenda junto do id e do fuso", async () => {
    const credencial: any = {
      companyId: 21,
      calendarId: "primary",
      scopes: COM_ESCRITA,
      refreshToken: "rt",
      accessToken: "at",
      expiresAt: new Date(Date.now() + 3600 * 1000),
      googleEmail: "destaqueseapi@gmail.com",
      createdAt: new Date()
    };
    credencial.update = jest.fn(async (campos: any) =>
      Object.assign(credencial, campos)
    );

    mock(GoogleCredential.findOne).mockResolvedValue(credencial);
    mock(listarAgendas).mockResolvedValue(AGENDAS);

    const status = await EscolherAgendaService(
      21,
      "varejo@group.calendar.google.com"
    );

    expect(credencial.update).toHaveBeenCalledWith({
      calendarId: "varejo@group.calendar.google.com",
      calendarTimeZone: "America/Sao_Paulo",
      calendarName: "Richardson - Ritech"
    });
    // O status devolvido já carrega o nome, que é o que a aba Agendamentos usa.
    expect(status.calendarNome).toBe("Richardson - Ritech");
  });

  it("recusa agenda que a conta não enxerga, sem gravar nada", async () => {
    const credencial: any = {
      companyId: 21,
      calendarId: "primary",
      scopes: COM_ESCRITA,
      update: jest.fn()
    };
    mock(GoogleCredential.findOne).mockResolvedValue(credencial);
    mock(listarAgendas).mockResolvedValue(AGENDAS);

    // `.rejects.toThrow()` não serve: o AppError deste projeto não estende
    // Error, e o jest não o reconhece como "throw". Captura-se o erro à mão.
    let erro: any = null;
    try {
      await EscolherAgendaService(
        21,
        "de-outro-cliente@group.calendar.google.com"
      );
    } catch (e) {
      erro = e;
    }

    expect(erro).not.toBeNull();
    expect(credencial.update).not.toHaveBeenCalled();
  });
});
