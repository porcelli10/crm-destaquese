import {
  codigoDoErroDaMeta,
  motivoDaFalhaNoEnvio,
  motivoDoErroDaMeta
} from "../motivoDaFalhaNoEnvio";
import AppError from "../../errors/AppError";

/** Monta um erro do axios no formato que a Graph API devolve. */
const erroDaMeta = (error: any, status = 400) => ({
  response: { status, data: { error } }
});

describe("motivoDaFalhaNoEnvio", () => {
  describe("131000 no envio é INCERTO (InovaTec 30/11: a Meta recusou e entregou)", () => {
    const sww = erroDaMeta({
      code: 131000,
      message: "(#131000) Something went wrong",
      error_data: { details: "Something went wrong" }
    });

    it("não diz que não foi enviada: avisa que pode ter chegado e pede para conferir", () => {
      const motivo = motivoDaFalhaNoEnvio(sww);
      expect(motivo).not.toContain("não foi enviada");
      expect(motivo).toContain("PODE ter chegado");
      expect(motivo).toContain("em dobro");
    });

    it("o código continua indo para a máquina (o agente decide por ele)", () => {
      expect(codigoDoErroDaMeta(sww)).toEqual({ metaCode: 131000 });
    });

    it("no webhook de status (failed) o 131000 segue como não entregue", () => {
      expect(motivoDoErroDaMeta({ code: 131000, title: "Something went wrong" })).toContain(
        "não foi enviada"
      );
    });

    it("Instagram/Messenger não mudam", () => {
      expect(motivoDaFalhaNoEnvio(sww, "instagram")).toContain("não foi enviada");
    });
  });

  describe("janela de 24h", () => {
    it("explica o 131047 sem mandar olhar a conexão", () => {
      const motivo = motivoDaFalhaNoEnvio(
        erroDaMeta({
          message: "(#131047) Re-engagement message",
          code: 131047,
          error_data: {
            details:
              "Message failed to send because more than 24 hours have passed since the customer last replied to this number."
          }
        })
      );

      expect(motivo).toContain("janela de 24 horas");
      expect(motivo).toContain("template");
      expect(motivo).not.toContain("Conexões");
    });

    it("reconhece o código antigo 470", () => {
      expect(motivoDaFalhaNoEnvio(erroDaMeta({ code: 470, message: "x" }))).toContain(
        "janela de 24 horas"
      );
    });

    it("reconhece pelo texto quando o código é desconhecido", () => {
      const motivo = motivoDaFalhaNoEnvio(
        erroDaMeta({
          code: 999999,
          message:
            "This message is sent outside of allowed window. Please check your message."
        })
      );

      expect(motivo).toContain("janela de 24 horas");
    });

    it("no Instagram diz que NÃO há template — lá não existe HSM", () => {
      const motivo = motivoDaFalhaNoEnvio(
        erroDaMeta({
          message: "(#10) This message is sent outside of allowed window.",
          code: 10,
          error_subcode: 2534022
        }),
        "instagram"
      );

      expect(motivo).toContain("Instagram");
      expect(motivo).toContain("não tem template");
    });

    it("no Instagram, #10 sem subcódigo admite as duas causas", () => {
      const motivo = motivoDaFalhaNoEnvio(
        erroDaMeta({ message: "(#10) Application does not have permission", code: 10 }),
        "instagram"
      );

      expect(motivo).toContain("24 horas");
      expect(motivo).toContain("permissão");
    });
  });

  describe("outros motivos conhecidos", () => {
    it("número que não recebe (131026)", () => {
      expect(motivoDaFalhaNoEnvio(erroDaMeta({ code: 131026 }))).toContain(
        "não conseguiu entregar"
      );
    });

    it("token revogado (190)", () => {
      expect(motivoDaFalhaNoEnvio(erroDaMeta({ code: 190 }))).toContain(
        "Reconecte o número"
      );
    });

    it("limite de envio (131048)", () => {
      expect(motivoDaFalhaNoEnvio(erroDaMeta({ code: 131048 }))).toContain(
        "limitou temporariamente"
      );
    });

    it("conta sem forma de pagamento (131042) manda ao Gerenciador, não à conexão", () => {
      const motivo = motivoDaFalhaNoEnvio(erroDaMeta({ code: 131042 }));
      expect(motivo).toContain("forma de pagamento");
      expect(motivo).toContain("Gerenciador de Negócios");
      // Repetir dá o mesmo erro: sugerir nova tentativa faria o atendente
      // insistir num envio que só sai depois de mexerem na conta da Meta.
      expect(motivo).not.toMatch(/tente de novo|tentar de novo/i);
      // E o problema não é do contato nem da janela.
      expect(motivo).not.toContain("janela");
    });

    it("131042 diz o mesmo vindo do webhook de status", () => {
      // A recusa por pagamento chega DEPOIS, no statuses[].errors[] — a Meta
      // aceita o POST e devolve wamid. As duas portas têm de falar igual.
      expect(
        motivoDoErroDaMeta({
          code: 131042,
          title: "Business eligibility payment issue",
          error_data: { details: "currency is not configured" }
        })
      ).toBe(motivoDaFalhaNoEnvio(erroDaMeta({ code: 131042 })));
    });

    it("template inexistente ou não aprovado (132001)", () => {
      const motivo = motivoDaFalhaNoEnvio(erroDaMeta({ code: 132001 }));
      expect(motivo).toContain("modelo");
      // O problema é do template, não do contato: falar em janela aqui mandaria
      // procurar do lado errado.
      expect(motivo).not.toContain("janela");
    });
  });

  describe("quando não sabemos explicar", () => {
    it("repassa o que a Meta disse, em vez de engolir", () => {
      const motivo = motivoDaFalhaNoEnvio(
        erroDaMeta({ code: 123456, message: "Something very specific broke" })
      );

      expect(motivo).toContain("Something very specific broke");
    });

    it("prefere os detalhes ao resumo", () => {
      const motivo = motivoDaFalhaNoEnvio(
        erroDaMeta({
          code: 123456,
          message: "resumo",
          error_data: { details: "o detalhe que importa" }
        })
      );

      expect(motivo).toContain("o detalhe que importa");
    });

    it("401 sem corpo da Meta ainda aponta a autorização", () => {
      expect(motivoDaFalhaNoEnvio({ response: { status: 401, data: {} } })).toContain(
        "autorização"
      );
    });

    it("falha de rede não é recusa — e o texto diz isso", () => {
      const motivo = motivoDaFalhaNoEnvio({
        code: "ECONNABORTED",
        message: "timeout of 30000ms exceeded"
      });

      expect(motivo).toContain("falha de comunicação");
    });

    it("erro irreconhecível mantém a chave antiga, que a tela traduz", () => {
      expect(motivoDaFalhaNoEnvio({})).toBe("ERR_SENDING_WAPP_MSG");
      expect(motivoDaFalhaNoEnvio(undefined)).toBe("ERR_SENDING_WAPP_MSG");
    });
  });

  /*
   * A recusa por janela quase nunca chega na resposta do POST: a Meta aceita
   * a mensagem, devolve o wamid, e manda `statuses[].errors[]` depois. O
   * formato é o mesmo, com um `title` no lugar do `message` — e a frase tem
   * de ser a MESMA dos dois lados.
   */
  describe("erro vindo do webhook de status", () => {
    const erroDoWebhook = {
      code: 131047,
      title: "Re-engagement message",
      message:
        "Message failed to send because more than 24 hours have passed since the customer last replied to this number.",
      error_data: {
        details:
          "Message failed to send because more than 24 hours have passed since the customer last replied to this number."
      }
    };

    it("diz o mesmo que diria na recusa do POST", () => {
      expect(motivoDoErroDaMeta(erroDoWebhook)).toBe(
        motivoDaFalhaNoEnvio({ response: { data: { error: erroDoWebhook } } })
      );
      expect(motivoDoErroDaMeta(erroDoWebhook)).toContain("janela de 24 horas");
    });

    it("reconhece pelo `title`, que só existe no webhook", () => {
      expect(
        motivoDoErroDaMeta({ code: 999999, title: "Re-engagement message" })
      ).toContain("janela de 24 horas");
    });

    it("sem erro nenhum, não inventa motivo", () => {
      expect(motivoDoErroDaMeta(undefined)).toBeNull();
      expect(motivoDoErroDaMeta({})).toBeNull();
    });
  });

  it("nunca lança, seja qual for a forma do erro", () => {
    expect(() => motivoDaFalhaNoEnvio(null)).not.toThrow();
    expect(() => motivoDaFalhaNoEnvio("string solta")).not.toThrow();
    expect(() => motivoDaFalhaNoEnvio({ response: { data: { error: null } } })).not.toThrow();
  });
});

describe("codigoDoErroDaMeta", () => {
  it("devolve código e subcódigo quando a Meta mandou os dois", () => {
    expect(
      codigoDoErroDaMeta(erroDaMeta({ code: 131047, error_subcode: 2534022 }))
    ).toEqual({ metaCode: 131047, metaSubcode: 2534022 });
  });
  it("só o código quando não há subcódigo", () => {
    expect(codigoDoErroDaMeta(erroDaMeta({ code: 131026 }))).toEqual({
      metaCode: 131026
    });
  });
  it("null quando o erro não veio da Meta (rede, sem corpo, código não numérico)", () => {
    expect(codigoDoErroDaMeta(new Error("ECONNRESET"))).toBeNull();
    expect(codigoDoErroDaMeta({ response: { status: 500, data: {} } })).toBeNull();
    expect(codigoDoErroDaMeta(erroDaMeta({ code: "abc" }))).toBeNull();
  });
  it("vai junto da frase no AppError, sem mudar a frase", () => {
    const err = erroDaMeta({ code: 131047, message: "(#131047) Re-engagement message" });
    const e = new AppError(motivoDaFalhaNoEnvio(err), 400, codigoDoErroDaMeta(err));
    expect(e.message).toContain("janela de 24 horas");
    expect(e.statusCode).toBe(400);
    expect(e.metaCode).toBe(131047);
    expect(e.metaSubcode).toBeUndefined();
    const semMeta = new AppError("x");
    expect(semMeta.metaCode).toBeUndefined();
  });
});
