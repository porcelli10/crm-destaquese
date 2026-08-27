import {
  gerarCodigoDeCupom,
  normalizarCodigoDeCupom
} from "../codigoDeCupom";

describe("geração do código", () => {
  it("sai no formato XXXX-XXXX", () => {
    expect(gerarCodigoDeCupom()).toMatch(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/);
  });

  /*
   * O CÓDIGO É DITADO EM VOZ ALTA e digitado por um atendente com fila na
   * frente. Zero e ó, um e i e ele, cinco e esse, u e vê: cada par é um cupom
   * válido dando recusado, com o cliente na frente e sem ninguém entender por
   * quê.
   *
   * Mil códigos é amostra suficiente — com 8 posições, a chance de um
   * caractere proibido não aparecer em 8.000 sorteios, se ele estivesse no
   * alfabeto, é desprezível.
   */
  it("nunca usa caractere ambíguo", () => {
    const proibidos = /[O0I1L5SUV]/;

    for (let i = 0; i < 1000; i += 1) {
      expect(gerarCodigoDeCupom().replace("-", "")).not.toMatch(proibidos);
    }
  });

  it("não repete em mil sorteios", () => {
    const vistos = new Set<string>();
    for (let i = 0; i < 1000; i += 1) vistos.add(gerarCodigoDeCupom());

    expect(vistos.size).toBe(1000);
  });
});

describe("normalização do que foi digitado", () => {
  /*
   * Quem digita está de pé atrás de um balcão. Recusar `ab7k m3pq` seria
   * recusar o cupom certo por causa da forma.
   */
  it("aceita minúscula, espaço e hífen esquecido", () => {
    expect(normalizarCodigoDeCupom("ab7k-m3pq")).toBe("AB7K-M3PQ");
    expect(normalizarCodigoDeCupom("ab7km3pq")).toBe("AB7K-M3PQ");
    expect(normalizarCodigoDeCupom("AB7K M3PQ")).toBe("AB7K-M3PQ");
    expect(normalizarCodigoDeCupom(" ab7k--m3pq ")).toBe("AB7K-M3PQ");
  });

  /*
   * NÃO conserta caractere ambíguo. Seria tentador — mas o alfabeto não tem
   * `0` nem `1`, então um deles digitado é erro de leitura de OUTRA coisa, e
   * adivinhar qual poderia validar um cupom que não existe.
   */
  it("não inventa a correção de caractere ambíguo", () => {
    expect(normalizarCodigoDeCupom("0B7K-M3PQ")).toBe("0B7K-M3PQ");
  });

  it("tamanho errado volta sem hífen, para não casar com nada", () => {
    expect(normalizarCodigoDeCupom("AB7K")).toBe("AB7K");
    expect(normalizarCodigoDeCupom("")).toBe("");
  });

  /*
   * O que sai do gerador tem de voltar igual da normalização. É o ciclo que a
   * consulta no balcão percorre, e quebrá-lo faria TODO cupom dar recusado.
   */
  it("o que foi gerado sobrevive a ser digitado", () => {
    for (let i = 0; i < 200; i += 1) {
      const codigo = gerarCodigoDeCupom();
      expect(normalizarCodigoDeCupom(codigo.toLowerCase())).toBe(codigo);
      expect(normalizarCodigoDeCupom(codigo.replace("-", " "))).toBe(codigo);
    }
  });
});
