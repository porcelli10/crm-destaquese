import envTokenAuth from "../envTokenAuth";

const chamar = (body: any = {}, query: any = {}) => {
  const next = jest.fn();
  let erro: any = null;
  try {
    envTokenAuth({ body, query } as any, {} as any, next);
  } catch (e) {
    erro = e;
  }
  return { next, erro };
};

describe("envTokenAuth", () => {
  const original = process.env.ENV_TOKEN;
  afterEach(() => {
    if (original === undefined) delete process.env.ENV_TOKEN;
    else process.env.ENV_TOKEN = original;
  });

  it("sem ENV_TOKEN no ambiente, requisição SEM token não passa", () => {
    // Era `undefined === undefined`: bastava não mandar nada.
    delete process.env.ENV_TOKEN;

    const { next, erro } = chamar();

    expect(next).not.toHaveBeenCalled();
    expect(erro).toMatchObject({ statusCode: 403 });
  });

  it("sem ENV_TOKEN, nem token vazio passa", () => {
    process.env.ENV_TOKEN = "";

    const { next } = chamar({ token: "" });

    expect(next).not.toHaveBeenCalled();
  });

  it("com ENV_TOKEN, passa o token certo no corpo ou na query", () => {
    process.env.ENV_TOKEN = "segredo";

    expect(chamar({ token: "segredo" }).next).toHaveBeenCalled();
    expect(chamar({}, { token: "segredo" }).next).toHaveBeenCalled();
  });

  it("com ENV_TOKEN, token errado ou ausente é recusado", () => {
    process.env.ENV_TOKEN = "segredo";

    expect(chamar({ token: "outro" }).erro).toMatchObject({ statusCode: 403 });
    expect(chamar().erro).toMatchObject({ statusCode: 403 });
  });
});
