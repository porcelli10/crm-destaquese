import {
  assinarDescadastro,
  conferirDescadastro,
  normalizarEmail,
  pareceEmail,
  urlDeDescadastro
} from "../EmailOptOutService";

jest.mock("../../../models/EmailOptOut", () => ({}));

/*
 * `default`, e não o objeto solto: o segredo é lido por `require(...).default`
 * de propósito — ver o comentário no serviço. Importá-lo no topo faria toda a
 * cadeia da cobrança exigir `JWT_SECRET` só para carregar.
 */
jest.mock("../../../config/auth", () => ({
  __esModule: true,
  default: { secret: "segredo-de-teste" }
}));

describe("normalizar o endereço", () => {
  it("apara e baixa a caixa", () => {
    expect(normalizarEmail("  Fulano@Gmail.COM ")).toBe("fulano@gmail.com");
  });

  /*
   * O Gmail ignora ponto e `+tag` no roteamento — e a maioria dos outros
   * provedores NÃO. Normalizar isso trataria `joao.silva@` e `joaosilva@` como
   * a mesma caixa, e bloquear a caixa errada cala uma cobrança legítima sem
   * ninguém saber por quê.
   */
  it("NÃO remove ponto nem +tag", () => {
    expect(normalizarEmail("joao.silva+loja@empresa.com.br")).toBe(
      "joao.silva+loja@empresa.com.br"
    );
  });

  it("reconhece o que é claramente lixo", () => {
    expect(pareceEmail("fulano@empresa.com.br")).toBe(true);
    expect(pareceEmail("fulano@empresa")).toBe(false);
    expect(pareceEmail("fulano")).toBe(false);
    expect(pareceEmail("")).toBe(false);
    expect(pareceEmail("a b@c.com")).toBe(false);
  });
});

describe("a assinatura do descadastro", () => {
  /*
   * A rota que recebe o clique é PÚBLICA. Sem assinatura, um `curl`
   * descadastraria qualquer cliente de qualquer loja — e a loja pararia de
   * conseguir cobrar sem nada dizendo por quê.
   */
  it("confere a própria assinatura", () => {
    const a = assinarDescadastro("fulano@x.com", 9);
    expect(conferirDescadastro("fulano@x.com", 9, a)).toBe(true);
  });

  it("recusa assinatura de OUTRA empresa", () => {
    // Senão o token da empresa 9 descadastraria o contato na empresa 10.
    const a = assinarDescadastro("fulano@x.com", 9);
    expect(conferirDescadastro("fulano@x.com", 10, a)).toBe(false);
  });

  it("recusa assinatura de OUTRO e-mail", () => {
    const a = assinarDescadastro("fulano@x.com", 9);
    expect(conferirDescadastro("outro@x.com", 9, a)).toBe(false);
  });

  it("recusa assinatura vazia, inventada ou truncada", () => {
    const a = assinarDescadastro("fulano@x.com", 9);

    expect(conferirDescadastro("fulano@x.com", 9, "")).toBe(false);
    expect(conferirDescadastro("fulano@x.com", 9, "a".repeat(32))).toBe(false);
    expect(conferirDescadastro("fulano@x.com", 9, a.slice(0, 16))).toBe(false);
  });

  it("o bloqueio global tem assinatura própria", () => {
    const global = assinarDescadastro("fulano@x.com", null);
    const daEmpresa = assinarDescadastro("fulano@x.com", 9);

    expect(global).not.toBe(daEmpresa);
    expect(conferirDescadastro("fulano@x.com", null, global)).toBe(true);
    expect(conferirDescadastro("fulano@x.com", null, daEmpresa)).toBe(false);
  });

  it("a caixa alta no e-mail não muda a assinatura", () => {
    // O link é copiado e colado por gente; o e-mail chega como veio no `To:`.
    const a = assinarDescadastro("Fulano@X.com", 9);
    expect(conferirDescadastro("fulano@x.com", 9, a)).toBe(true);
  });

  it("tem 32 hex — 128 bits, inadivinhável e cabe na URL", () => {
    expect(assinarDescadastro("fulano@x.com", 9)).toMatch(/^[0-9a-f]{32}$/);
  });
});

describe("a URL de descadastro", () => {
  const antes = process.env.BACKEND_URL;

  beforeAll(() => {
    process.env.BACKEND_URL = "https://api2.exemplo.com.br/";
  });

  afterAll(() => {
    process.env.BACKEND_URL = antes;
  });

  it("aponta para a rota pública e leva a assinatura", () => {
    const url = urlDeDescadastro("fulano@x.com", 9);

    // Sem barra dobrada: a base vem com barra no fim em metade das instalações.
    expect(url).toContain("https://api2.exemplo.com.br/public/email/descadastro?");
    expect(url).not.toContain(".br//public");
    expect(url).toContain("empresa=9");
    expect(url).toMatch(/a=[0-9a-f]{32}/);
  });

  it("o e-mail vai codificado na query", () => {
    // `+` num e-mail é caractere válido e viraria espaço sem codificação.
    const url = urlDeDescadastro("joao+loja@x.com", 9);
    expect(url).toContain("joao%2Bloja%40x.com");
  });
});
