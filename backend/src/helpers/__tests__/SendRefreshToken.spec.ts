/*
 * O que se prova aqui é UMA coisa: o cookie tem prazo, e o prazo é o MESMO do
 * refresh token que ele carrega.
 *
 * Sem `maxAge` o `jrt` é cookie de SESSÃO — some quando a janela fecha,
 * inclusive quando o Chrome se reinicia sozinho para atualizar. O token dentro
 * dele valia 30 dias e o portador durava até o fim do expediente: na manhã
 * seguinte não havia o que renovar e a pessoa caía no login sem nada ter
 * expirado de verdade.
 *
 * `config/auth` aborta na carga sem `JWT_SECRET`, e queremos o módulo de
 * VERDADE (é o acoplamento entre os dois que está sendo medido). Daí o
 * `resetModules` + `require` depois de montar o ambiente, em vez de mock.
 */
const carregar = (refreshExpiresIn?: string) => {
  jest.resetModules();
  process.env.JWT_SECRET = "segredo-de-teste";
  process.env.JWT_REFRESH_SECRET = "segredo-de-refresh-de-teste";
  if (refreshExpiresIn === undefined) {
    delete process.env.JWT_REFRESH_EXPIRES_IN;
  } else {
    process.env.JWT_REFRESH_EXPIRES_IN = refreshExpiresIn;
  }

  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const authConfig = require("../../config/auth").default;
  // eslint-disable-next-line @typescript-eslint/no-var-requires, global-require
  const { SendRefreshToken } = require("../SendRefreshToken");

  const res = { cookie: jest.fn() };
  SendRefreshToken(res, "um.refresh.token");

  return { authConfig, opcoes: res.cookie.mock.calls[0][2] };
};

const ambienteOriginal = { ...process.env };

afterEach(() => {
  process.env = { ...ambienteOriginal };
});

describe("SendRefreshToken", () => {
  it("dá ao cookie o MESMO prazo do refresh token", () => {
    const { authConfig, opcoes } = carregar();

    expect(authConfig.refreshExpiresIn).toBe("30d");
    expect(opcoes.maxAge).toBe(30 * 24 * 60 * 60 * 1000);
    expect(opcoes.maxAge).toBe(authConfig.refreshExpiresInMs);
  });

  it("acompanha a variável de ambiente, em vez de um número escrito no helper", () => {
    const { authConfig, opcoes } = carregar("90d");

    expect(authConfig.refreshExpiresIn).toBe("90d");
    expect(opcoes.maxAge).toBe(90 * 24 * 60 * 60 * 1000);
  });

  it("continua httpOnly", () => {
    const { opcoes } = carregar();
    expect(opcoes.httpOnly).toBe(true);
  });
});

describe("config/auth", () => {
  it("o token de acesso dura uma jornada, e não 15 minutos", () => {
    const { authConfig } = carregar();
    expect(authConfig.expiresIn).toBe("8h");
  });

  /*
   * Falhar no BOOT, e não no login. `sign()` só reclamaria na hora de emitir o
   * token — ou seja, na cara de quem está tentando entrar, com 500 e sem dizer
   * o motivo. Aqui o container não sobe e o erro nomeia o formato aceito.
   */
  it("derruba o boot quando a duração é ilegível", () => {
    expect(() => carregar("1 day")).toThrow(/JWT_REFRESH_EXPIRES_IN inválido/);
  });
});
