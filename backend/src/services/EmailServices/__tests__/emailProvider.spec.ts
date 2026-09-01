const post = jest.fn();
const get = jest.fn();

jest.mock("axios", () => ({
  __esModule: true,
  default: {
    post: (...a: any[]) => post(...a),
    get: (...a: any[]) => get(...a)
  }
}));

jest.mock("nodemailer", () => ({
  __esModule: true,
  default: { createTransport: () => ({}) }
}));

jest.mock("../../../models/EmailIntegration", () => ({}));

import {
  acharProvedorDeEmail,
  camposDoProvedor,
  camposFaltando,
  montarProvedorDeEmail,
  precisaDeServidor,
  PRESET_GMAIL,
  PROVEDORES_DE_EMAIL,
  traduzirErroResend,
  traduzirErroSmtp
} from "../emailProvider";

const resend = (over: any = {}) =>
  ({
    provider: "resend",
    password: "re_chave",
    fromEmail: "financeiro@loja.com.br",
    fromName: "Loja",
    replyTo: null,
    ...over
  } as any);

beforeEach(() => {
  jest.clearAllMocks();
  post.mockResolvedValue({ data: { id: "abc" } });
  get.mockResolvedValue({ data: { data: [] } });
});

describe("o catálogo dirige a tela e a validação", () => {
  it("tem os três provedores, e o Gmail vem primeiro", () => {
    /*
     * A ORDEM é a recomendação, e o Gmail assumiu a frente por medição: as
     * lojas daqui usam Gmail, e um endereço @gmail.com só pode ser enviado
     * pelos servidores do Google. Com o Resend na frente, as duas primeiras
     * integrações da base foram parar em Resend com remetente @gmail.com —
     * recusadas por domínio não verificado.
     */
    expect(PROVEDORES_DE_EMAIL.map(p => p.key)).toEqual([
      "gmail",
      "resend",
      "smtp"
    ]);
  });

  it("só o SMTP genérico precisa de servidor", () => {
    expect(precisaDeServidor("smtp")).toBe(true);
    expect(precisaDeServidor("resend")).toBe(false);
    // O do Gmail sai do preset — cobrá-lo da tela seria pedir o impossível.
    expect(precisaDeServidor("gmail")).toBe(false);
  });

  it("o Gmail pede só endereço e senha de app", () => {
    expect(camposDoProvedor("gmail")).toEqual(["usuario", "credencial"]);
  });

  /*
   * O campo do remetente é o que impede o estrago silencioso: o Google
   * reescreve o `From` que não bate com a conta autenticada, então um
   * "enviar como" ali aceitaria um endereço que a loja veria na configuração
   * e o cliente nunca receberia.
   */
  it("o Gmail NÃO oferece o campo de remetente", () => {
    expect(camposDoProvedor("gmail")).not.toContain("remetente");
    expect(camposDoProvedor("smtp")).toContain("remetente");
  });

  it("o preset aponta para o Google, em 587 com STARTTLS", () => {
    expect(PRESET_GMAIL).toEqual({
      host: "smtp.gmail.com",
      port: 587,
      // 465 também funciona; a 587 atravessa mais rede corporativa.
      secure: false
    });
  });

  it("o Resend não pede porta, segurança nem usuário", () => {
    const campos = camposDoProvedor("resend");

    expect(campos).not.toContain("servidor");
    expect(campos).not.toContain("porta");
    expect(campos).not.toContain("usuario");
    expect(campos).toContain("credencial");
  });

  /*
   * O Gmail não é provedor novo: é o SMTP com servidor e porta decididos. Uma
   * classe própria duplicaria o transporte e a tradução de erro, e as duas
   * divergiriam justamente no 535 — o erro que mais aparece aqui.
   */
  it("o Gmail é atendido pela classe do SMTP", () => {
    const p = montarProvedorDeEmail({
      provider: "gmail",
      host: "smtp.gmail.com",
      port: 587,
      secure: false,
      username: "loja@gmail.com",
      password: "senha-de-app",
      fromEmail: "loja@gmail.com"
    } as any);

    expect(p.nome).toBe("smtp");
  });

  it("no Gmail, a credencial que falta se chama senha de app", () => {
    const faltando = camposFaltando({
      provider: "gmail",
      username: "loja@gmail.com",
      fromEmail: "loja@gmail.com",
      password: ""
    } as any);

    expect(faltando).toContain("a senha de app");
  });

  it("provedor desconhecido não tem campos (e não quebra)", () => {
    expect(camposDoProvedor("carteiro")).toEqual([]);
    expect(acharProvedorDeEmail("carteiro")).toBeUndefined();
  });
});

describe("o que falta é por PROVEDOR", () => {
  /*
   * Cravar "falta o servidor" recusaria toda conta do Resend, pedindo um campo
   * que a tela daquele provedor nem desenha.
   */
  it("Resend sem servidor está COMPLETO", () => {
    expect(camposFaltando(resend({ host: null }))).toEqual([]);
  });

  it("SMTP sem servidor está incompleto", () => {
    expect(
      camposFaltando({
        provider: "smtp",
        host: null,
        password: "x",
        fromEmail: "a@b.com"
      } as any)
    ).toContain("o servidor");
  });

  it("a frase da credencial muda com o provedor", () => {
    expect(camposFaltando(resend({ password: "" }))).toContain("a chave de API");
    expect(
      camposFaltando({
        provider: "smtp",
        host: "smtp.x",
        password: "",
        fromEmail: "a@b.com"
      } as any)
    ).toContain("a senha");
  });

  it("sem remetente, falta o endereço de envio", () => {
    expect(camposFaltando(resend({ fromEmail: null, username: null }))).toContain(
      "o endereço de envio"
    );
  });
});

describe("o envio pelo Resend", () => {
  it("manda o corpo no formato da API", async () => {
    await montarProvedorDeEmail(resend()).enviar({
      para: "cliente@x.com",
      assunto: "Cobranca",
      texto: "puro",
      html: "<b>rico</b>"
    });

    const [url, corpo, opcoes] = post.mock.calls[0];

    expect(url).toBe("https://api.resend.com/emails");
    expect(corpo.from).toBe("Loja <financeiro@loja.com.br>");
    // `to` é ARRAY na API do Resend; string é recusada.
    expect(corpo.to).toEqual(["cliente@x.com"]);
    expect(corpo.subject).toBe("Cobranca");
    expect(corpo.text).toBe("puro");
    expect(corpo.html).toBe("<b>rico</b>");
    expect(opcoes.headers.Authorization).toBe("Bearer re_chave");
  });

  /*
   * A API do Resend usa `reply_to` com underline. Um `replyTo` seria ACEITO e
   * ignorado — e a resposta do cliente ("já paguei, segue o comprovante")
   * voltaria para a caixa de disparo, que muitas lojas não leem.
   */
  it("usa reply_to com underline, não replyTo", async () => {
    await montarProvedorDeEmail(
      resend({ replyTo: "atendimento@loja.com.br" })
    ).enviar({ para: "c@x.com", assunto: "a", texto: "b" });

    const corpo = post.mock.calls[0][1];

    expect(corpo.reply_to).toBe("atendimento@loja.com.br");
    expect(corpo.replyTo).toBeUndefined();
  });

  it("leva o List-Unsubscribe adiante", async () => {
    await montarProvedorDeEmail(resend()).enviar({
      para: "c@x.com",
      assunto: "a",
      texto: "b",
      cabecalhos: { "List-Unsubscribe": "<https://x/u>" }
    });

    expect(post.mock.calls[0][1].headers["List-Unsubscribe"]).toBe(
      "<https://x/u>"
    );
  });

  it("sem nome, o remetente é só o endereço", async () => {
    await montarProvedorDeEmail(resend({ fromName: null })).enviar({
      para: "c@x.com",
      assunto: "a",
      texto: "b"
    });

    expect(post.mock.calls[0][1].from).toBe("financeiro@loja.com.br");
  });

  it("falha vira erro traduzido, nunca exceção", async () => {
    post.mockRejectedValue({
      response: { status: 403, data: { message: "domain is not verified" } }
    });

    const r = await montarProvedorDeEmail(resend()).enviar({
      para: "c@x.com",
      assunto: "a",
      texto: "b"
    });

    expect(r.ok).toBe(false);
    expect(r.erro).toContain("domínio não está verificado");
  });
});

describe("o teste da credencial não manda e-mail", () => {
  it("lista domínios em vez de disparar", async () => {
    get.mockResolvedValue({
      data: { data: [{ name: "loja.com.br", status: "verified" }] }
    });

    const r = await montarProvedorDeEmail(resend()).verificar();

    expect(get).toHaveBeenCalledWith(
      "https://api.resend.com/domains",
      expect.anything()
    );
    expect(post).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    expect(r.aviso).toBeUndefined();
  });

  /*
   * A falha mais provável deste provedor: chave perfeita, domínio não
   * verificado. Um "ok" verde aqui deixaria o envio falhar depois, longe de
   * quem clicou em Testar.
   */
  it("chave boa com domínio NÃO verificado devolve ok COM aviso", async () => {
    get.mockResolvedValue({
      data: { data: [{ name: "outra.com.br", status: "verified" }] }
    });

    const r = await montarProvedorDeEmail(resend()).verificar();

    expect(r.ok).toBe(true);
    expect(r.aviso).toContain("loja.com.br");
    expect(r.aviso).toContain("não está verificado");
    // Diz quais existem, para a pessoa perceber que digitou o domínio errado.
    expect(r.aviso).toContain("outra.com.br");
  });

  it("sem domínio nenhum, o aviso manda cadastrar", async () => {
    get.mockResolvedValue({ data: { data: [] } });

    const r = await montarProvedorDeEmail(resend()).verificar();

    expect(r.aviso).toContain("Nenhum domínio verificado");
  });

  it("domínio pendente NÃO conta como verificado", async () => {
    get.mockResolvedValue({
      data: { data: [{ name: "loja.com.br", status: "pending" }] }
    });

    expect((await montarProvedorDeEmail(resend()).verificar()).aviso).toBeDefined();
  });

  it("chave inválida é erro, não aviso", async () => {
    get.mockRejectedValue({ response: { status: 401, data: {} } });

    const r = await montarProvedorDeEmail(resend()).verificar();

    expect(r.ok).toBe(false);
    expect(r.erro).toContain("re_");
  });
});

describe("os erros traduzidos apontam para a correção", () => {
  it("Resend: 403 de domínio manda cadastrar DNS", () => {
    const t = traduzirErroResend({
      response: { status: 403, data: { message: "The domain is not verified" } }
    });

    expect(t).toContain("Domains");
    expect(t).toContain("DNS");
  });

  it("Resend: 429 fala de limite, não de credencial", () => {
    expect(traduzirErroResend({ response: { status: 429, data: {} } })).toContain(
      "Limite"
    );
  });

  it("Resend: erro desconhecido devolve a mensagem do servidor", () => {
    expect(
      traduzirErroResend({ response: { status: 500, data: { message: "boom" } } })
    ).toBe("boom");
  });

  /*
   * O 535 do Gmail lê como "a senha está errada" quando a senha está certa e o
   * que falta é uma senha de APP. É o chamado nº 1 deste canal.
   */
  it("SMTP: 535 do Gmail explica a senha de app", () => {
    const t = traduzirErroSmtp({ code: "EAUTH", response: "535 ..." });

    expect(t).toContain("SENHA DE APP");
  });

  it("SMTP: porta errada fala de porta", () => {
    expect(traduzirErroSmtp({ code: "ECONNECTION" })).toContain("465");
  });
});

/*
 * O botão "Criar senha de app" é desenhado a partir DESTES campos — a tela não
 * tem endereço nem rótulo escrito nela. Um `site` removido por engano some com
 * o botão sem quebrar nada, e ninguém nota até alguém precisar dele.
 */
describe("o catálogo carrega o link que a tela desenha", () => {
  const acharProvedor = (k: string) =>
    PROVEDORES_DE_EMAIL.find(p => p.key === k) as any;

  it("o Gmail leva à página de senhas de app", () => {
    const gmail = acharProvedor("gmail");

    expect(gmail.site).toBe("https://myaccount.google.com/apppasswords");
    expect(gmail.siteRotulo).toBeTruthy();
  });

  it("e a variante com conta tem o lugar da conta, e volta para a mesma página", () => {
    const gmail = acharProvedor("gmail");

    // Sem o marcador, a tela mandaria a URL crua e o seletor de conta abriria
    // vazio — que é o mesmo que não passar por ele.
    expect(gmail.siteComConta).toContain("{conta}");
    expect(gmail.siteComConta).toContain("myaccount.google.com/apppasswords");
  });

  it("o SMTP genérico NÃO tem link", () => {
    // Não existe uma página única para "o e-mail da sua hospedagem". Um botão
    // ali abriria a página errada, que é pior do que não ter botão.
    expect(acharProvedor("smtp").site).toBeUndefined();
  });

  it("todo provedor com link tem rótulo", () => {
    const semRotulo = PROVEDORES_DE_EMAIL.filter(
      (p: any) => p.site && !p.siteRotulo
    ).map((p: any) => p.key);

    expect(semRotulo).toEqual([]);
  });
});
