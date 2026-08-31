import {
  ehLinkEncurtado,
  extrairCoordenadas
} from "../localizacaoParaEnvio";

/**
 * Os formatos que a versão de 2026-08-31 recusava e que aparecem na prática.
 *
 * O `localizacaoParaEnvio.spec.ts` já cobre os que funcionavam; este arquivo é
 * o que nasceu do primeiro uso real, em que o envio foi recusado.
 */

const perto = (v: number, alvo: number) => Math.abs(v - alvo) < 0.0002;

describe("coordenadas copiadas do app (DMS)", () => {
  /*
   * É o que o botão "Copiar coordenadas" do Google Maps devolve em boa parte
   * dos aparelhos. Recusá-lo mandava o atendente contornar o caminho que o
   * próprio Maps oferece.
   */
  it('entende 3°03\'48.1"S 59°55\'58.9"W', () => {
    const c = extrairCoordenadas("3°03'48.1\"S 59°55'58.9\"W");

    expect(c).not.toBeNull();
    expect(perto(c!.latitude, -3.06336)).toBe(true);
    expect(perto(c!.longitude, -59.93303)).toBe(true);
  });

  it("aceita N/E positivos", () => {
    const c = extrairCoordenadas("48°51'29.6\"N 2°17'40.2\"E");

    expect(perto(c!.latitude, 48.85822)).toBe(true);
    expect(perto(c!.longitude, 2.29450)).toBe(true);
  });

  it('aceita "O" de Oeste, que é como se escreve em português', () => {
    const c = extrairCoordenadas("3°03'48.1\"S 59°55'58.9\"O");
    expect(c!.longitude).toBeLessThan(0);
  });

  it("aceita as aspas curvas que alguns teclados inserem", () => {
    const c = extrairCoordenadas("3°03’48.1”S 59°55’58.9”W");
    expect(c).not.toBeNull();
  });
});

describe("a coordenada do MARCADOR vence a da câmera", () => {
  /*
   * Numa URL de lugar, o `@` é o centro da câmera e o `!3d!4d` é o pino. Podem
   * estar a dezenas de metros um do outro, e é o pino que a pessoa quer mandar.
   */
  it("prefere !3d!4d ao @", () => {
    const url =
      "https://www.google.com/maps/place/Loja/@-3.0600000,-59.9300000,17z/" +
      "data=!3m1!4b1!4m6!3m5!1s0x0:0x0!8m2!3d-3.0633544!4d-59.9330211";

    const c = extrairCoordenadas(url);

    expect(perto(c!.latitude, -3.0633544)).toBe(true);
    expect(perto(c!.longitude, -59.9330211)).toBe(true);
  });

  it("sem !3d!4d, o @ continua valendo", () => {
    const c = extrairCoordenadas(
      "https://www.google.com/maps/place/Loja/@-3.06,-59.93,17z"
    );

    expect(perto(c!.latitude, -3.06)).toBe(true);
  });
});

describe("vírgula como separador DECIMAL (pt-BR)", () => {
  it("entende -3,06335 -59,93302 separados por espaço", () => {
    const c = extrairCoordenadas("-3,06335 -59,93302");

    expect(perto(c!.latitude, -3.06335)).toBe(true);
    expect(perto(c!.longitude, -59.93302)).toBe(true);
  });

  /*
   * O que distingue os dois papéis da vírgula é o ESPAÇO: o separador tem, o
   * decimal não.
   */
  it("entende -3,06335, -59,93302 (vírgula+espaço separa)", () => {
    const c = extrairCoordenadas("-3,06335, -59,93302");

    expect(perto(c!.latitude, -3.06335)).toBe(true);
    expect(perto(c!.longitude, -59.93302)).toBe(true);
  });

  /*
   * ESTE é o defeito que o teste encontrou, e ele era pior do que a recusa
   * relatada: sem espaço nenhum não dá para saber onde termina a latitude, e a
   * versão anterior devolvia `(-3, 63)` — um ponto no Oceano Índico, dentro da
   * faixa válida e portanto aceito em silêncio.
   */
  it("recusa quando não há espaço para desambiguar", () => {
    expect(extrairCoordenadas("-3,06335,-59,93302")).toBeNull();
  });

  it("nunca devolve a coordenada truncada do defeito antigo", () => {
    const c = extrairCoordenadas("-3,06335, -59,93302");
    expect(c!.longitude).not.toBe(63);
  });

  it("não estraga o par decimal com PONTO separado por vírgula", () => {
    const c = extrairCoordenadas("-3.06335, -59.93302");
    expect(perto(c!.latitude, -3.06335)).toBe(true);
  });
});

describe("o que continua sendo recusado, de propósito", () => {
  it("endereço escrito por extenso", () => {
    expect(extrairCoordenadas("Av. Constantino Nery, 100, Manaus")).toBeNull();
  });

  it("texto qualquer", () => {
    expect(extrairCoordenadas("bom dia, tudo bem?")).toBeNull();
    expect(extrairCoordenadas("")).toBeNull();
    expect(extrairCoordenadas(null)).toBeNull();
  });

  it("coordenada fora da faixa não passa", () => {
    // 999 não é latitude. Inventar seria pior do que recusar.
    expect(extrairCoordenadas("999,999")).toBeNull();
  });

  /*
   * O link encurtado NÃO é reconhecido offline — ele não carrega coordenada
   * nenhuma no texto. Quem o resolve é o `resolverLinkDoMaps`, abrindo o
   * redirecionamento.
   */
  it("link encurtado não tem coordenada no próprio texto", () => {
    expect(extrairCoordenadas("https://maps.app.goo.gl/aBcDeF123")).toBeNull();
  });
});

describe("reconhecer que é um link encurtado", () => {
  it("reconhece os dois encurtadores do Google", () => {
    expect(ehLinkEncurtado("https://maps.app.goo.gl/aBcDeF")).toBe(true);
    expect(ehLinkEncurtado("https://goo.gl/maps/aBcDeF")).toBe(true);
  });

  it("não confunde com a URL completa", () => {
    expect(
      ehLinkEncurtado("https://www.google.com/maps/place/Loja/@-3.06,-59.93,17z")
    ).toBe(false);
  });

  /*
   * Um encurtador de OUTRO dono não entra: resolvê-lo seria seguir um
   * redirecionamento controlado por terceiro a partir do nosso servidor.
   */
  it("não aceita encurtador de terceiro", () => {
    expect(ehLinkEncurtado("https://bit.ly/aBcDeF")).toBe(false);
    expect(ehLinkEncurtado("https://maps.app.goo.gl.evil.com/x")).toBe(false);
  });
});
