import {
  mensagemDeServidorIndisponivel,
  MENSAGEM_SERVIDOR_INDISPONIVEL,
  MENSAGEM_SEM_INTERNET
} from "../servidorIndisponivel";

const axiosErr = extra => ({ config: {}, isAxiosError: true, message: "Request failed", ...extra });

describe("mensagemDeServidorIndisponivel", () => {
  it("502, 503 e 504 do proxy viram a mensagem de atualização", () => {
    for (const status of [502, 503, 504]) {
      expect(mensagemDeServidorIndisponivel(axiosErr({ response: { status, data: "Bad Gateway" } }), true)).toBe(
        MENSAGEM_SERVIDOR_INDISPONIVEL
      );
    }
  });

  it("sem resposta: atualização se há internet, aviso de rede se não há", () => {
    expect(mensagemDeServidorIndisponivel(axiosErr({ message: "Network Error" }), true)).toBe(MENSAGEM_SERVIDOR_INDISPONIVEL);
    expect(mensagemDeServidorIndisponivel(axiosErr({ message: "Network Error" }), false)).toBe(MENSAGEM_SEM_INTERNET);
  });

  it("erro do backend (400, 403, 500 com motivo) e cancelamento não são tocados", () => {
    expect(mensagemDeServidorIndisponivel(axiosErr({ response: { status: 400, data: { error: "ERR_X" } } }), true)).toBeNull();
    expect(mensagemDeServidorIndisponivel(axiosErr({ response: { status: 500 } }), true)).toBeNull();
    expect(mensagemDeServidorIndisponivel(axiosErr({ code: "ERR_CANCELED" }), true)).toBeNull();
    expect(mensagemDeServidorIndisponivel(new Error("bug"), true)).toBeNull();
    expect(mensagemDeServidorIndisponivel("texto", true)).toBeNull();
  });
});
