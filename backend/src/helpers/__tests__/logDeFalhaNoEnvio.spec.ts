import { logger } from "../../utils/logger";
import { logDeFalhaNoEnvio } from "../logDeFalhaNoEnvio";

jest.mock("../../utils/logger", () => ({
  logger: { error: jest.fn() }
}));

const linha = (): string => (logger.error as jest.Mock).mock.calls[0][0];

const ticket = { id: 42, companyId: 33, whatsappId: 7 };

/** O formato real que a Cloud API devolve numa recusa. */
const erroDaMeta = {
  response: {
    data: {
      error: {
        message: "(#131000) Something went wrong",
        code: 131000,
        type: "OAuthException",
        error_data: { messaging_product: "whatsapp", details: "Something went wrong" }
      }
    }
  }
};

describe("logDeFalhaNoEnvio", () => {
  beforeEach(() => {
    (logger.error as jest.Mock).mockClear();
  });

  it("escreve empresa, ticket e conexão — é o que faltava para diagnosticar", () => {
    logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, erroDaMeta);

    expect(linha()).toContain("empresa 33");
    expect(linha()).toContain("ticket 42");
    expect(linha()).toContain("conexão 7");
  });

  it("mantém o rótulo do sender, para o grep de sempre continuar valendo", () => {
    logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, erroDaMeta);

    expect(linha()).toContain("SendTextMessageOfficial error");
  });

  it("leva o payload da Meta, com o código à vista", () => {
    logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, erroDaMeta);

    expect(linha()).toContain("131000");
    expect(linha()).toContain("Something went wrong");
  });

  it("é UMA linha só — o console.log multilinha é que quebrava o grep", () => {
    logDeFalhaNoEnvio("SendMediaMessageOfficial", ticket, erroDaMeta);

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(linha()).not.toContain("\n");
  });

  it("cai no message quando não há resposta HTTP (falha de rede)", () => {
    logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, {
      message: "timeout of 15000ms exceeded"
    });

    expect(linha()).toContain("timeout of 15000ms exceeded");
  });

  it("sobrevive a erro com referência circular, que o axios produz", () => {
    const circular: any = { message: "socket hang up" };
    circular.self = circular;
    circular.response = { data: circular };

    expect(() =>
      logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, circular)
    ).not.toThrow();
    expect(linha()).toContain("socket hang up");
  });

  it("corta payload gigante, mas depois do código — ele vem no começo", () => {
    const gigante = {
      response: {
        data: {
          error: {
            message: "(#131000) Something went wrong",
            code: 131000,
            lixo: "x".repeat(5000)
          }
        }
      }
    };

    logDeFalhaNoEnvio("SendTextMessageOfficial", ticket, gigante);

    expect(linha().length).toBeLessThan(1000);
    expect(linha()).toContain("131000");
  });

  it("não escreve o número do contato — o log fica em disco sem prazo", () => {
    logDeFalhaNoEnvio(
      "SendTextMessageOfficial",
      { ...ticket, ...{ contact: { number: "5511987654321" } } } as any,
      erroDaMeta
    );

    expect(linha()).not.toContain("5511987654321");
  });

  it("ticket ausente vira '?' em vez de quebrar o envio", () => {
    expect(() =>
      logDeFalhaNoEnvio("SendTextMessageHub", undefined, erroDaMeta)
    ).not.toThrow();

    expect(linha()).toContain("empresa ?");
    expect(linha()).toContain("ticket ?");
  });
});
