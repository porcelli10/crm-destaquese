/*
 * As regras que decidem se a aba continua viva.
 *
 * Errar aqui não dá erro em lugar nenhum: dá uma aba que parou de receber
 * evento (`tokenUtilizavel` frouxo demais, o socket abre e o servidor derruba)
 * ou um painel que recarrega sozinho (`precisaRenovar` apertado demais, ou uma
 * margem que come boa parte da vida do token). Foram os dois defeitos reais de
 * 2026-08-20.
 */
jest.mock("../../services/api", () => ({
  __esModule: true,
  default: { post: jest.fn(), defaults: { headers: {} } },
}));

import api from "../../services/api";
import {
  guardarToken,
  lerTokenGuardado,
  precisaRenovar,
  renovarToken,
  tokenUtilizavel,
  venceEm,
} from "../tokenDaSessao";

const base64url = (obj) =>
  Buffer.from(JSON.stringify(obj))
    .toString("base64")
    .replace(/=+$/, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");

/** Um JWT de mentira, mas com `iat`/`exp` de verdade — é só o que se lê aqui. */
const tokenQue = ({ emitidoHaMs, venceEmMs }) => {
  const agora = Date.now();
  const payload = {
    iat: Math.floor((agora - emitidoHaMs) / 1000),
    exp: Math.floor((agora + venceEmMs) / 1000),
  };
  return `${base64url({ alg: "HS256", typ: "JWT" })}.${base64url(payload)}.assinatura`;
};

const HORA = 60 * 60 * 1000;

/** O token de hoje: 8 horas de vida. */
const deOitoHoras = (faltamMs) =>
  tokenQue({ emitidoHaMs: 8 * HORA - faltamMs, venceEmMs: faltamMs });

beforeEach(() => {
  localStorage.clear();
  api.post.mockReset();
});

describe("venceEm", () => {
  it("lê o exp do token", () => {
    const t = deOitoHoras(3 * HORA);
    expect(venceEm(t)).toBeGreaterThan(Date.now() + 2.9 * HORA);
  });

  it("devolve 0 para o que não dá para ler, em vez de explodir", () => {
    expect(venceEm(null)).toBe(0);
    expect(venceEm("nao-e-um-jwt")).toBe(0);
    expect(venceEm("")).toBe(0);
  });
});

describe("tokenUtilizavel", () => {
  it("aceita token com pouca vida pela frente", () => {
    // A pergunta é só se VENCEU. Um token com 1 minuto abre socket
    // normalmente; quem renova é o relógio, no tempo dele. Exigir margem aqui
    // é o que recarregava o painel a cada 15 minutos em 2026-08-20.
    expect(tokenUtilizavel(deOitoHoras(60 * 1000))).toBe(true);
  });

  it("recusa token vencido e ausente", () => {
    expect(tokenUtilizavel(tokenQue({ emitidoHaMs: 9 * HORA, venceEmMs: -HORA }))).toBe(false);
    expect(tokenUtilizavel(null)).toBe(false);
  });

  it("aceita token SEM exp: quem decide isso é o servidor", () => {
    const semExp = `${base64url({ alg: "HS256" })}.${base64url({ id: 1 })}.x`;
    expect(tokenUtilizavel(semExp)).toBe(true);
  });
});

describe("precisaRenovar", () => {
  it("não renova token recém-emitido", () => {
    expect(precisaRenovar(deOitoHoras(8 * HORA))).toBe(false);
    expect(precisaRenovar(deOitoHoras(3 * HORA))).toBe(false);
  });

  it("renova quando entra no último quarto da vida", () => {
    // 8h de vida => margem de 2h.
    expect(precisaRenovar(deOitoHoras(1.5 * HORA))).toBe(true);
  });

  it("renova token já vencido — é a aba que o navegador congelou", () => {
    expect(precisaRenovar(tokenQue({ emitidoHaMs: 20 * HORA, venceEmMs: -12 * HORA }))).toBe(true);
  });

  /*
   * A margem é uma FRAÇÃO da vida, não um número cravado. É o que permite
   * mexer em `JWT_EXPIRES_IN` no servidor sem tocar no frontend — com margem
   * fixa, baixar o prazo do token faria a conta renovar tarde demais.
   */
  it("acompanha a vida do token, e nunca desce do piso de 5 minutos", () => {
    const deQuinzeMinutos = (faltamMs) =>
      tokenQue({ emitidoHaMs: 15 * 60 * 1000 - faltamMs, venceEmMs: faltamMs });

    expect(precisaRenovar(deQuinzeMinutos(10 * 60 * 1000))).toBe(false);
    expect(precisaRenovar(deQuinzeMinutos(4 * 60 * 1000))).toBe(true);
  });

  it("não tenta renovar o que não existe, nem o token sem exp", () => {
    expect(precisaRenovar(null)).toBe(false);
    const semExp = `${base64url({ alg: "HS256" })}.${base64url({ id: 1 })}.x`;
    expect(precisaRenovar(semExp)).toBe(false);
  });
});

describe("guardarToken", () => {
  it("grava no localStorage, que é de onde o socket lê", () => {
    guardarToken("abc");
    expect(lerTokenGuardado()).toBe("abc");
    expect(api.defaults.headers.Authorization).toBe("Bearer abc");
  });

  it("lerTokenGuardado devolve null com lixo no localStorage", () => {
    localStorage.setItem("token", "{ isto nao e json");
    expect(lerTokenGuardado()).toBeNull();
  });

  /*
   * O veneno de 2026-11-26: um bundle sem REACT_APP_BACKEND_URL recebia o
   * index.html como resposta de login, chamava guardarToken(undefined), e o
   * setItem gravava a STRING "undefined". A partir daí JSON.parse lançava no
   * interceptor e NENHUMA requisição saía — login incluído, sem erro na tela.
   */
  it("guardarToken(undefined) NÃO grava nada e preserva o token que estava lá", () => {
    guardarToken("valido");
    guardarToken(undefined);
    expect(lerTokenGuardado()).toBe("valido");
    guardarToken(null);
    expect(lerTokenGuardado()).toBe("valido");
  });

  it('a string "undefined" guardada lê como null, nunca lança', () => {
    localStorage.setItem("token", "undefined");
    expect(lerTokenGuardado()).toBeNull();
  });

  it("valor JSON que não é string (número, objeto) lê como null", () => {
    localStorage.setItem("token", "123");
    expect(lerTokenGuardado()).toBeNull();
    localStorage.setItem("token", '{"a":1}');
    expect(lerTokenGuardado()).toBeNull();
  });
});

describe("renovarToken", () => {
  it("guarda o token novo e o devolve", async () => {
    api.post.mockResolvedValue({ data: { token: "novo" } });

    await expect(renovarToken()).resolves.toBe("novo");
    expect(lerTokenGuardado()).toBe("novo");
  });

  /*
   * São quatro gatilhos (relógio, visibilitychange, focus, online) e eles
   * disparam JUNTOS no pior momento — quando o notebook acorda, os quatro
   * acontecem no mesmo segundo. Sem a trava, cada um abriria uma requisição, e
   * cada resposta reescreveria o localStorage enquanto o socket lê de lá.
   */
  it("é UMA requisição, mesmo chamada quatro vezes de uma vez", async () => {
    let liberar;
    api.post.mockReturnValue(
      new Promise((resolve) => {
        liberar = () => resolve({ data: { token: "novo" } });
      })
    );

    const chamadas = [renovarToken(), renovarToken(), renovarToken(), renovarToken()];
    liberar();

    expect(await Promise.all(chamadas)).toEqual(["novo", "novo", "novo", "novo"]);
    expect(api.post).toHaveBeenCalledTimes(1);
  });

  it("libera a trava depois, para a próxima renovação acontecer", async () => {
    api.post.mockResolvedValue({ data: { token: "um" } });
    await renovarToken();
    api.post.mockResolvedValue({ data: { token: "dois" } });
    await expect(renovarToken()).resolves.toBe("dois");
    expect(api.post).toHaveBeenCalledTimes(2);
  });

  /*
   * Nunca lança: quem chama está no meio de reconectar um socket ou de atender
   * um relógio. E não desloga ninguém — quem decide isso é o interceptor de
   * resposta do `useAuth`.
   */
  it("devolve null quando falha, sem lançar e sem apagar o token guardado", async () => {
    guardarToken("velho");
    api.post.mockRejectedValue(new Error("rede caiu"));

    await expect(renovarToken()).resolves.toBeNull();
    expect(lerTokenGuardado()).toBe("velho");
  });

  it("devolve null quando a resposta vem sem token", async () => {
    api.post.mockResolvedValue({ data: {} });
    await expect(renovarToken()).resolves.toBeNull();
  });
});
