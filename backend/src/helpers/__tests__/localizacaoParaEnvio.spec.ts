import {
  extrairCoordenadas,
  coordenadasParaEnvio,
  urlDaLocalizacao
} from "../localizacaoParaEnvio";
import AppError from "../../errors/AppError";

const recusa = (valor: unknown): AppError | null => {
  try {
    coordenadasParaEnvio(valor);
    return null;
  } catch (erro) {
    return erro as AppError;
  }
};

describe("extrairCoordenadas", () => {
  it("lê o par digitado à mão", () => {
    expect(extrairCoordenadas("-3.06335, -59.93302")).toEqual({
      latitude: -3.06335,
      longitude: -59.93302
    });
  });

  it("lê o formato que o próprio CRM grava", () => {
    expect(
      extrairCoordenadas("https://maps.google.com/maps?q=-3.06335,-59.93302")
    ).toEqual({ latitude: -3.06335, longitude: -59.93302 });
  });

  /*
   * O caso que mais se cola: a URL da barra de endereço do Maps. O `17z` do
   * zoom vem logo depois da longitude e não pode ser confundido com ela.
   */
  it("lê a URL de mapa com @lat,lng,zoom", () => {
    expect(
      extrairCoordenadas("https://www.google.com/maps/@-3.06335,-59.93302,17z")
    ).toEqual({ latitude: -3.06335, longitude: -59.93302 });
  });

  /*
   * A URL de LUGAR tem o nome antes do `@`, e às vezes um `?q=` com o nome
   * dentro. Procurar o par depois do `@` é o que impede de casar algum número
   * do nome do lugar.
   */
  it("lê a URL de lugar, ignorando o nome antes do @", () => {
    expect(
      extrairCoordenadas(
        "https://www.google.com/maps/place/Loja+24+Horas/@-3.06335,-59.93302,17z/data=!3m1"
      )
    ).toEqual({ latitude: -3.06335, longitude: -59.93302 });
  });

  it("lê o formato loc:", () => {
    expect(
      extrairCoordenadas("https://www.google.com/maps?q=loc:-3.06335,-59.93302")
    ).toEqual({ latitude: -3.06335, longitude: -59.93302 });
  });

  it("lê coordenada inteira e positiva", () => {
    expect(extrairCoordenadas("10,20")).toEqual({
      latitude: 10,
      longitude: 20
    });
  });

  it("devolve null para vazio, nulo e texto sem par", () => {
    expect(extrairCoordenadas("")).toBeNull();
    expect(extrairCoordenadas(null)).toBeNull();
    expect(extrairCoordenadas(undefined)).toBeNull();
    expect(extrairCoordenadas("a loja fica na avenida principal")).toBeNull();
  });

  /*
   * Link encurtado NÃO é resolvido: fazê-lo exigiria seguir o redirecionamento
   * ou a API de Geocoding — chave, cobrança, e o endereço saindo do painel.
   * Melhor recusar dizendo o que fazer do que adivinhar uma coordenada, porque
   * a mensagem SAI para o cliente e não tem desfazer.
   */
  it("NÃO resolve link encurtado", () => {
    expect(extrairCoordenadas("https://maps.app.goo.gl/AbC123")).toBeNull();
  });

  it("recusa coordenada fora da faixa do planeta", () => {
    expect(extrairCoordenadas("999,-59.93")).toBeNull();
    expect(extrairCoordenadas("-3.06,999")).toBeNull();
  });
});

describe("coordenadasParaEnvio", () => {
  it("devolve as coordenadas quando dá para ler", () => {
    expect(coordenadasParaEnvio("-3.06,-59.93")).toEqual({
      latitude: -3.06,
      longitude: -59.93
    });
  });

  it("recusa com 400 e explica o que fazer", () => {
    const erro = recusa("https://maps.app.goo.gl/AbC123");

    expect(erro).toBeInstanceOf(AppError);
    expect(erro?.statusCode).toBe(400);
    expect(erro?.message).toMatch(/maps.app.goo.gl/);
  });

  it("recusa vazio", () => {
    expect(recusa("")).toBeInstanceOf(AppError);
  });
});

describe("urlDaLocalizacao", () => {
  /*
   * O formato TEM de ser o mesmo dos quatro webhooks: é o corpo que a prévia da
   * lista, o card do Kanban, o Painel "Ao vivo" e o PDF leem. Uma localização
   * enviada gravada em outro formato apareceria diferente das 1.281 que já
   * existem.
   */
  it("monta a mesma URL que os webhooks gravam", () => {
    expect(
      urlDaLocalizacao({ latitude: -3.06335, longitude: -59.93302 })
    ).toBe("https://maps.google.com/maps?q=-3.06335,-59.93302");
  });
});
