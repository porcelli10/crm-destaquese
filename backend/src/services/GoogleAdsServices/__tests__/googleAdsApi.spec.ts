import {
  soDigitos,
  explicarErroDoGoogle,
  googleAdsConfigurado,
  corpoDoEnvio,
  recusadoPeloNivelDeAcesso,
  mccDaAgencia
} from "../googleAdsApi";

/*
 * O formato que o Google exige, e a tradução das recusas.
 *
 * Spec separado do serviço de propósito: lá o módulo inteiro é mockado (para
 * não falar com a rede), e função pura testada contra o próprio mock não
 * testa nada.
 *
 * O envio é pela Data Manager API desde 09/11/2026 (o `uploadClickConversions`
 * recusa integração nova). O formato abaixo é o DOCUMENTADO; a primeira venda
 * real é que confirma.
 */

describe("o corpo do envio (Data Manager events:ingest)", () => {
  const base = {
    customerId: "909-503-0903",
    loginCustomerId: "766-594-7037",
    conversionActionId: "123",
    gclid: "Cj0_GCLID",
    valor: 350,
    moeda: "BRL",
    quando: new Date(Date.UTC(2026, 10, 9, 18, 30, 0)),
    orderId: "ticket-42"
  };

  it("conta do cliente como operatingAccount e o MCC como loginAccount, sem hífen", () => {
    const [destino] = corpoDoEnvio(base).destinations;
    expect(destino.operatingAccount).toEqual({ accountType: "GOOGLE_ADS", accountId: "9095030903" });
    expect((destino as any).loginAccount).toEqual({ accountType: "GOOGLE_ADS", accountId: "7665947037" });
    // Na Data Manager a ação de conversão é o "destino do produto".
    expect(destino.productDestinationId).toBe("123");
  });

  it("sem MCC, não manda loginAccount vazio", () => {
    const [destino] = corpoDoEnvio({ ...base, loginCustomerId: null }).destinations;
    expect(destino).not.toHaveProperty("loginAccount");
  });

  it("evento com gclid, data RFC 3339, valor, moeda e transação", () => {
    const [evento] = corpoDoEnvio(base).events;
    expect(evento.adIdentifiers).toEqual({ gclid: "Cj0_GCLID" });
    expect(evento.eventTimestamp).toBe("2026-11-09T18:30:00.000Z");
    expect(evento.conversionValue).toBe(350);
    expect(evento.currency).toBe("BRL");
    expect(evento.transactionId).toBe("ticket-42");
  });

  it("validateOnly só quando pedido", () => {
    expect(corpoDoEnvio(base)).not.toHaveProperty("validateOnly");
    expect(corpoDoEnvio({ ...base, soValidar: true })).toHaveProperty("validateOnly", true);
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
    ["DEVELOPER_TOKEN_NOT_APPROVED", "Básico"],
    ["CUSTOMER_NOT_ALLOWLISTED_FOR_THIS_FEATURE", "Data Manager"],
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
    expect(explicarErroDoGoogle({}).length).toBeGreaterThan(0);
    expect(explicarErroDoGoogle({})).toContain("não explicou o motivo");
  });
});

describe("recusa pelo nível de acesso do projeto (Exploração)", () => {
  it("reconhece a resposta real do convite de vínculo", () => {
    // Resposta medida em 09/11/2026 ao convidar uma conta para o MCC.
    const err = {
      response: {
        data: {
          error: {
            status: "PERMISSION_DENIED",
            details: [{ errors: [{ errorCode: { authorizationError: "DEVELOPER_TOKEN_NOT_APPROVED" }, message: "This method is not allowed for use with explorer access. Please apply for basic or standard access." }] }]
          }
        }
      }
    };
    expect(recusadoPeloNivelDeAcesso(err)).toBe(true);
  });

  it("outra recusa não é confundida com nível de acesso", () => {
    expect(recusadoPeloNivelDeAcesso({ response: { data: { error: { status: "NOT_FOUND" } } } })).toBe(false);
  });
});

describe("a configuração do servidor", () => {
  const original = { ...process.env };
  afterEach(() => {
    process.env = { ...original };
  });

  it("NÃO exige developer token (aposentado em 09/2026)", () => {
    delete process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
    process.env.GOOGLE_ADS_CLIENT_ID = "cid";
    process.env.GOOGLE_ADS_CLIENT_SECRET = "sec";
    expect(googleAdsConfigurado()).toBe(true);
  });

  it("sem o client OAuth, não está configurado", () => {
    delete process.env.GOOGLE_ADS_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_ADS_CLIENT_SECRET;
    delete process.env.GOOGLE_CLIENT_SECRET;
    expect(googleAdsConfigurado()).toBe(false);
  });

  it("o MCC sai só com dígitos", () => {
    process.env.GOOGLE_ADS_MCC_ID = "766-594-7037";
    expect(mccDaAgencia()).toBe("7665947037");
  });
});
