/*
 * O passo de avaliação do Google, antes do cadastro da roleta.
 *
 * O que estes testes travam é a assimetria que decide o comportamento: o
 * interruptor ligado SEM link não produz passo nenhum. Se isso regredir, a
 * página põe um botão sem destino na frente do formulário e a campanha para de
 * receber lead — em silêncio, com o cartaz já colado na parede.
 */
import {
  normalizarUrlDeAvaliacao,
  deveMostrarAvaliacao
} from "../avaliacaoDoGoogle";

describe("normalizarUrlDeAvaliacao", () => {
  it("aceita os formatos que as lojas usam de verdade", () => {
    // Medidos nas mensagens em produção em 2026-08-27: 8 links `g.page` e 2 no
    // formato longo do writereview.
    expect(
      normalizarUrlDeAvaliacao("https://g.page/r/CdL_L0cmuYwPEAE/review")
    ).toBe("https://g.page/r/CdL_L0cmuYwPEAE/review");

    expect(
      normalizarUrlDeAvaliacao(
        "https://search.google.com/local/writereview?placeid=ChIJAbH3yeW-yJQRBKJ5DklOl8c"
      )
    ).toContain("writereview?placeid=");
  });

  it("carimba o https no link colado sem esquema", () => {
    // É assim que ele sai do painel do Google na maioria das vezes. Recusar
    // faria o admin brigar com o campo sem entender o que falta.
    expect(normalizarUrlDeAvaliacao("g.page/r/CdL_L0cmuYwPEAE/review")).toBe(
      "https://g.page/r/CdL_L0cmuYwPEAE/review"
    );
  });

  it("recusa esquema que executa código em vez de navegar", () => {
    expect(normalizarUrlDeAvaliacao("javascript:alert(1)")).toBeNull();
    expect(normalizarUrlDeAvaliacao("  JavaScript:alert(1)")).toBeNull();
    expect(normalizarUrlDeAvaliacao("data:text/html,<script>")).toBeNull();
  });

  it("recusa vazio, espaço e host sem ponto", () => {
    expect(normalizarUrlDeAvaliacao("")).toBeNull();
    expect(normalizarUrlDeAvaliacao("   ")).toBeNull();
    expect(normalizarUrlDeAvaliacao(null)).toBeNull();
    expect(normalizarUrlDeAvaliacao(undefined)).toBeNull();
    // `new URL("https://")` não lança — só devolve host vazio, e um href sem
    // host é um botão que não faz nada.
    expect(normalizarUrlDeAvaliacao("https://")).toBeNull();
    expect(normalizarUrlDeAvaliacao("avalie")).toBeNull();
  });

  it("recusa link absurdamente longo", () => {
    expect(normalizarUrlDeAvaliacao(`https://g.page/${"x".repeat(600)}`)).toBeNull();
  });

  it("não restringe o host ao Google", () => {
    // Uma lista fechada recusaria o quarto formato em silêncio. As lojas já
    // usam três, e encurtador próprio é comum.
    expect(normalizarUrlDeAvaliacao("https://maps.app.goo.gl/abc123")).toBe(
      "https://maps.app.goo.gl/abc123"
    );
  });
});

describe("deveMostrarAvaliacao", () => {
  it("exige o interruptor E o link", () => {
    const url = "https://g.page/r/CdL_L0cmuYwPEAE/review";

    expect(
      deveMostrarAvaliacao({ googleReviewEnabled: true, googleReviewUrl: url })
    ).toBe(true);
  });

  it("ligado SEM link não mostra o passo — é a guarda que importa", () => {
    // Sem isto, o cadastro fica atrás de um botão que não vai a lugar nenhum e
    // a campanha para de receber lead sem nada dizendo por quê.
    expect(
      deveMostrarAvaliacao({ googleReviewEnabled: true, googleReviewUrl: null })
    ).toBe(false);
    expect(
      deveMostrarAvaliacao({ googleReviewEnabled: true, googleReviewUrl: "  " })
    ).toBe(false);
    expect(
      deveMostrarAvaliacao({
        googleReviewEnabled: true,
        googleReviewUrl: "javascript:alert(1)"
      })
    ).toBe(false);
  });

  it("desligado não mostra, mesmo com link guardado", () => {
    // O link fica no banco de propósito: desligar e religar a campanha não
    // pode custar redigitar o endereço.
    expect(
      deveMostrarAvaliacao({
        googleReviewEnabled: false,
        googleReviewUrl: "https://g.page/r/CdL_L0cmuYwPEAE/review"
      })
    ).toBe(false);
  });

  it("campo ausente conta como desligado", () => {
    expect(deveMostrarAvaliacao({})).toBe(false);
  });
});
