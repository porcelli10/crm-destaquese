import {
  dataParaGoogleAds,
  soDigitos,
  explicarErroDoGoogle,
  googleAdsConfigurado
} from "../googleAdsApi";

/*
 * O formato que o Google Ads exige, e a tradução das recusas.
 *
 * Spec separado do serviço de propósito: lá o módulo inteiro é mockado (para
 * não falar com a rede), e função pura testada contra o próprio mock não
 * testa nada.
 *
 * NADA aqui foi exercitado contra a API real — ela exige um developer token
 * com acesso Basic aprovado pelo Google, que ainda não existe. Estes testes
 * travam o formato DOCUMENTADO; a primeira conexão real é que vai dizer se ele
 * está certo.
 */

describe("a data que o Google Ads exige", () => {
  it("NÃO é ISO 8601", () => {
    // A API quer `yyyy-MM-dd HH:mm:ss+HH:mm`: espaço no lugar do "T" e fuso
    // explícito, nunca "Z". Mandar `toISOString()`, que é o reflexo natural,
    // responde um erro de validação genérico que não diz qual campo errou.
    const d = new Date(Date.UTC(2026, 7, 19, 14, 5, 9));

    expect(dataParaGoogleAds(d)).toBe("2026-08-19 14:05:09+00:00");
    expect(dataParaGoogleAds(d)).not.toContain("T");
    expect(dataParaGoogleAds(d)).not.toContain("Z");
  });

  it("preenche com zero à esquerda", () => {
    const d = new Date(Date.UTC(2026, 0, 2, 3, 4, 5));
    expect(dataParaGoogleAds(d)).toBe("2026-01-02 03:04:05+00:00");
  });

  it("não depende do fuso do servidor", () => {
    // Escrevemos sempre em UTC com "+00:00". Usando a hora local, a mesma
    // venda sairia com hora diferente conforme a máquina que rodasse.
    const d = new Date(Date.UTC(2026, 7, 19, 23, 30, 0));
    expect(dataParaGoogleAds(d)).toBe("2026-08-19 23:30:00+00:00");
  });
});

describe("o id da conta", () => {
  it("perde o hífen", () => {
    // O Google mostra "123-456-7890" e a API recusa o hífen. Quem copia do
    // painel cola com hífen, e o erro que isso produz parece "conta não
    // existe" — longe da causa.
    expect(soDigitos("123-456-7890")).toBe("1234567890");
    expect(soDigitos(" 123 456 7890 ")).toBe("1234567890");
    expect(soDigitos(null)).toBe("");
  });
});

describe("a recusa do Google, em português", () => {
  const casos: Array<[string, string]> = [
    ["CLICK_NOT_FOUND", "90 dias"],
    ["EXPIRED_CLICK", "janela"],
    ["CONVERSION_PRECEDES_CLICK", "anterior"],
    ["INVALID_CONVERSION_ACTION", "ação de conversão"],
    ["CUSTOMER_NOT_ENABLED", "não está ativa"],
    ["DEVELOPER_TOKEN_NOT_APPROVED", "Basic"],
    ["PERMISSION_DENIED", "MCC"]
  ];

  it.each(casos)("%s vira uma frase que diz o que fazer", (codigo, trecho) => {
    expect(explicarErroDoGoogle({ errors: [{ errorCode: codigo }] })).toContain(
      trecho
    );
  });

  it("motivo desconhecido volta com o texto original, nunca inventado", () => {
    // Mesma régua do `motivoDaFalhaNoEnvio`: inglês específico é melhor que
    // português inventado.
    expect(explicarErroDoGoogle({ message: "Something odd happened" })).toBe(
      "Something odd happened"
    );
  });

  it("sem nada reconhecível, admite que não sabe", () => {
    expect(explicarErroDoGoogle({})).toContain("não explicou o motivo");
  });
});

describe("a configuração do servidor", () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it("exige o developer token — sem ele nenhuma conversão sai", () => {
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    expect(googleAdsConfigurado()).toBe(false);
  });

  it("com as três variáveis, está configurado", () => {
    process.env.GOOGLE_ADS_DEVELOPER_TOKEN = "dev";
    process.env.GOOGLE_CLIENT_ID = "cid";
    process.env.GOOGLE_CLIENT_SECRET = "sec";
    expect(googleAdsConfigurado()).toBe(true);
  });
});
