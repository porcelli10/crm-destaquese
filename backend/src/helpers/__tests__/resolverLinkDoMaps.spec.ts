const request = jest.fn();

jest.mock("https", () => ({
  __esModule: true,
  default: { request: (...a: any[]) => request(...a) },
  request: (...a: any[]) => request(...a)
}));

import {
  coordenadasDoQueFoiColado,
  resolverLinkDoMaps
} from "../resolverLinkDoMaps";

/**
 * Uma resposta falsa: devolve `location` e nada mais.
 *
 * O serviço nunca lê o corpo — só os cabeçalhos —, então o dublê só precisa do
 * `resume()` que o código chama para descartar o que vier.
 */
const respondeCom = (location?: string) => (url: any, opts: any, cb: any) => {
  const req = {
    on: jest.fn(),
    end: jest.fn(() => {
      cb({ headers: location ? { location } : {}, resume: jest.fn() });
    }),
    destroy: jest.fn()
  };
  return req;
};

/** Encadeia respostas, uma por salto. */
const respondeEmSequencia = (destinos: (string | undefined)[]) => {
  let i = 0;
  return (url: any, opts: any, cb: any) => {
    const destino = destinos[i];
    i += 1;
    const req = {
      on: jest.fn(),
      end: jest.fn(() => {
        cb({ headers: destino ? { location: destino } : {}, resume: jest.fn() });
      }),
      destroy: jest.fn()
    };
    return req;
  };
};

beforeEach(() => jest.clearAllMocks());

describe("resolver o link encurtado", () => {
  /*
   * É o caminho que o botão Compartilhar do app do Google Maps produz — o mais
   * comum de todos, e o que o CRM recusava.
   */
  it("segue o redirecionamento e lê a coordenada do destino", async () => {
    request.mockImplementation(
      respondeCom(
        "https://www.google.com/maps/place/Loja/@-3.06335,-59.93302,17z"
      )
    );

    const c = await resolverLinkDoMaps("https://maps.app.goo.gl/aBcDeF");

    expect(c).toEqual({ latitude: -3.06335, longitude: -59.93302 });
  });

  it("usa HEAD e nunca baixa o corpo", async () => {
    request.mockImplementation(
      respondeCom("https://www.google.com/maps/@-3.06,-59.93,17z")
    );

    await resolverLinkDoMaps("https://maps.app.goo.gl/x");

    expect(request.mock.calls[0][1].method).toBe("HEAD");
  });

  /*
   * O Google às vezes passa por uma URL de consentimento DEPOIS da que já
   * trazia as coordenadas. Parar só no último salto as perderia.
   */
  it("pega a coordenada no meio da cadeia, não só no fim", async () => {
    request.mockImplementation(
      respondeEmSequencia([
        "https://www.google.com/maps/place/X/@-3.06,-59.93,17z",
        "https://www.google.com/sorry/index?continue=..."
      ])
    );

    const c = await resolverLinkDoMaps("https://maps.app.goo.gl/x");

    expect(c).not.toBeNull();
    expect(c!.latitude).toBeCloseTo(-3.06, 4);
  });

  it("sem redirecionamento, devolve null em vez de lançar", async () => {
    request.mockImplementation(respondeCom(undefined));

    await expect(
      resolverLinkDoMaps("https://maps.app.goo.gl/x")
    ).resolves.toBeNull();
  });
});

describe("a guarda de SSRF", () => {
  /*
   * Um encurtador é, por definição, um redirecionamento controlado por
   * terceiro. Sem a lista de hosts, quem colasse um link no painel faria o
   * NOSSO servidor bater onde quisesse — inclusive na rede interna.
   */
  it("não segue redirecionamento para fora do Google", async () => {
    request.mockImplementation(respondeCom("http://169.254.169.254/latest/meta-data/"));

    await expect(
      resolverLinkDoMaps("https://maps.app.goo.gl/x")
    ).resolves.toBeNull();
  });

  it("nem para um host que só PARECE do Google", async () => {
    request.mockImplementation(
      respondeCom("https://maps.app.goo.gl.evil.com/@-3.06,-59.93,17z")
    );

    await expect(
      resolverLinkDoMaps("https://maps.app.goo.gl/x")
    ).resolves.toBeNull();
  });

  it("recusa a origem que não é do Google, sem nem abrir conexão", async () => {
    await expect(resolverLinkDoMaps("https://bit.ly/x")).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("recusa http puro", async () => {
    await expect(
      resolverLinkDoMaps("http://maps.app.goo.gl/x")
    ).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });
});

describe("a rede só é tocada quando precisa", () => {
  it("coordenada colada nem abre conexão", async () => {
    const c = await coordenadasDoQueFoiColado("-3.06335, -59.93302");

    expect(c).toEqual({ latitude: -3.06335, longitude: -59.93302 });
    expect(request).not.toHaveBeenCalled();
  });

  it("URL completa nem abre conexão", async () => {
    const c = await coordenadasDoQueFoiColado(
      "https://www.google.com/maps/place/Loja/@-3.06,-59.93,17z"
    );

    expect(c).not.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("texto que não é localização nem abre conexão", async () => {
    await expect(coordenadasDoQueFoiColado("bom dia")).resolves.toBeNull();
    expect(request).not.toHaveBeenCalled();
  });

  it("link encurtado ABRE, porque não há outro jeito", async () => {
    request.mockImplementation(
      respondeCom("https://www.google.com/maps/@-3.06,-59.93,17z")
    );

    await coordenadasDoQueFoiColado("https://maps.app.goo.gl/x");

    expect(request).toHaveBeenCalledTimes(1);
  });
});
