import {
  normalizarMarcador,
  podeSerMarcador,
  MINIMO_DE_CARACTERES,
  MINIMO_DE_CONTATOS
} from "../marcadorDeOrigem";

// As frases abaixo são REAIS: saíram da produção em 2026-08-19, agrupando a 1ª
// mensagem recebida de cada atendimento. Se alguém mexer na normalização, é
// contra elas que a mudança tem de passar — não contra exemplos inventados.
const GOOGLE_IBTECH =
  "Olá, vim do Google e gostaria de solicitar um atendimento especializado ibtech";
const GOOGLE_GERAL =
  "Olá, vim do Google e gostaria de solicitar um atendimento especializado!";
const SITE = "Olá, vim do seu site e gostaria de mais informações, pode me ajudar?";
const ANUNCIO_EMPRESA_15 = "Olá! Vi o anúncio e quero mais informações, por favor.";

describe("normalizarMarcador", () => {
  it("tira acento e maiúscula", () => {
    expect(normalizarMarcador("Olá, VIM do Google")).toBe("ola, vim do google");
  });

  it("colapsa espaço e quebra de linha", () => {
    // O mesmo texto pré-preenchido chega ora numa linha, ora em duas, conforme
    // o cliente de WhatsApp. Sem isto, a mesma campanha viraria duas regras.
    expect(normalizarMarcador("Olá,\n  vim   do\tGoogle  ")).toBe(
      "ola, vim do google"
    );
  });

  it("aceita nulo e indefinido sem quebrar", () => {
    expect(normalizarMarcador(null)).toBe("");
    expect(normalizarMarcador(undefined)).toBe("");
  });

  it("é idempotente — normalizar duas vezes dá o mesmo", () => {
    // A regra é gravada normalizada e comparada normalizada. Se a função não
    // fosse idempotente, uma regra deixaria de casar com ela mesma.
    const uma = normalizarMarcador(GOOGLE_IBTECH);
    expect(normalizarMarcador(uma)).toBe(uma);
  });

  it("NÃO junta as duas campanhas do Google da empresa 9", () => {
    // "...especializado ibtech" (992 contatos) e "...especializado!" (356) são
    // anúncios diferentes. Normalizar pontuação ou palavra final destruiria a
    // única distinção de campanha que este caminho oferece.
    expect(normalizarMarcador(GOOGLE_IBTECH)).not.toBe(
      normalizarMarcador(GOOGLE_GERAL)
    );
  });

  it("junta a mesma frase escrita com e sem acento", () => {
    expect(normalizarMarcador(ANUNCIO_EMPRESA_15)).toBe(
      normalizarMarcador("Ola! Vi o anuncio e quero mais informacoes, por favor.")
    );
  });

  it("preserva emoji, que faz parte da frase de alguns clientes", () => {
    // A empresa 7 usa "🔴Olá, vim da ...". Descartar o emoji faria a regra
    // gravada não casar com a mensagem que a originou.
    const comEmoji = normalizarMarcador('🔴Olá, vim da "jacellguaruja.com.br"');
    expect(comEmoji).toContain("🔴");
    expect(comEmoji).toContain("jacellguaruja.com.br");
  });
});

describe("podeSerMarcador", () => {
  it("aceita as frases reais de marcação", () => {
    [GOOGLE_IBTECH, GOOGLE_GERAL, SITE, ANUNCIO_EMPRESA_15].forEach(frase => {
      expect(podeSerMarcador(frase)).toBe(true);
    });
  });

  it("recusa cumprimento", () => {
    // Estes são os grupos que aparecem dezenas de vezes abaixo de 20
    // caracteres na base — gente escrevendo, não campanha.
    ["oi", "Olá", "bom dia", "Boa tarde", "ola tudo bem?"].forEach(texto => {
      expect(podeSerMarcador(texto)).toBe(false);
    });
  });

  it("recusa vazio, nulo e só espaço", () => {
    expect(podeSerMarcador("")).toBe(false);
    expect(podeSerMarcador(null)).toBe(false);
    expect(podeSerMarcador("            ")).toBe(false);
  });

  it("mede o comprimento DEPOIS de colapsar o espaço", () => {
    // 30 espaços não fazem uma frase. Medindo antes, qualquer mensagem com
    // espaço sobrando passaria no filtro barato e custaria uma comparação.
    expect(podeSerMarcador(`oi${" ".repeat(40)}`)).toBe(false);
  });

  it("o limite é o documentado", () => {
    expect(podeSerMarcador("x".repeat(MINIMO_DE_CARACTERES - 1))).toBe(false);
    expect(podeSerMarcador("x".repeat(MINIMO_DE_CARACTERES))).toBe(true);
  });
});

describe("os limiares", () => {
  it("ficam dentro do vão medido na base", () => {
    // Abaixo de 20 caracteres são dezenas de grupos por tamanho (cumprimentos);
    // a partir de 33 é sempre um grupo só (texto de máquina). O limite tem de
    // cair no meio, sem encostar em nenhuma das duas pontas.
    expect(MINIMO_DE_CARACTERES).toBeGreaterThan(20);
    expect(MINIMO_DE_CARACTERES).toBeLessThan(33);
  });

  it("exige mais de um contato, senão uma pessoa vira campanha", () => {
    expect(MINIMO_DE_CONTATOS).toBeGreaterThan(1);
  });
});
