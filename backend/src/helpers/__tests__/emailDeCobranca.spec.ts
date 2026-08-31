import {
  assuntoDaCobranca,
  escaparHtml,
  montarEmailDeCobranca
} from "../emailDeCobranca";

describe("o HTML é escapado", () => {
  /*
   * O nome do cliente vem do WhatsApp, ou seja, de FORA. Sem escapar, um
   * contato chamado `<script>` viraria script dentro do e-mail de todos os
   * clientes daquela loja.
   */
  it("neutraliza tag vinda do nome do contato", () => {
    const { html } = montarEmailDeCobranca({
      texto: 'Oi <script>alert("x")</script>, tudo bem?'
    });

    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
  });

  it("escapa os cinco caracteres perigosos", () => {
    expect(escaparHtml(`<>&"'`)).toBe("&lt;&gt;&amp;&quot;&#39;");
  });

  it("o & vira &amp; ANTES dos outros, senão escapa duas vezes", () => {
    // Trocando a ordem, `<` viraria `&amp;lt;` e apareceria literal na tela.
    expect(escaparHtml("<")).toBe("&lt;");
  });

  it("nulo não vira a string 'null' dentro do e-mail", () => {
    expect(escaparHtml(null)).toBe("");
    expect(escaparHtml(undefined)).toBe("");
  });

  it("escapa também a URL de descadastro", () => {
    const { html } = montarEmailDeCobranca({
      texto: "oi",
      urlDeDescadastro: 'https://x.com/?a=1"><script>'
    });

    expect(html).not.toContain('"><script>');
  });
});

describe("o assunto", () => {
  it("diz lembrete quando ainda não venceu", () => {
    expect(assuntoDaCobranca({ empresaNome: "Loja", atraso: 0 })).toBe(
      "Lembrete de pagamento | Loja"
    );
  });

  it("diz cobrança em aberto quando está vencido", () => {
    expect(assuntoDaCobranca({ empresaNome: "Loja", atraso: 5 })).toBe(
      "Cobranca em aberto | Loja"
    );
  });

  it("leva a descrição quando existe", () => {
    expect(
      assuntoDaCobranca({ empresaNome: "Loja", descricao: "Troca de tela" })
    ).toBe("Lembrete de pagamento - Troca de tela | Loja");
  });

  it("sem empresa, não sobra separador solto", () => {
    expect(assuntoDaCobranca({})).toBe("Lembrete de pagamento");
  });

  /*
   * "URGENTE", "!!!" e cifrão no começo são exatamente os padrões que os
   * filtros de spam pontuam — e o e-mail cairia na pasta errada, o que aqui
   * significa uma cobrança que ninguém vê e uma loja achando que o cliente
   * ignorou.
   */
  it("não usa os gatilhos de spam", () => {
    const a = assuntoDaCobranca({ empresaNome: "Loja", atraso: 90 });

    expect(a).not.toMatch(/URGENTE|!!!|^\s*R\$|GRATIS|PROMO/i);
  });
});

describe("o corpo", () => {
  it("o texto puro vai SEMPRE junto do HTML", () => {
    // É o que aparece na prévia da caixa de entrada e o que resta quando o
    // cliente bloqueia HTML — que é o padrão em muitos deles.
    const { texto, html } = montarEmailDeCobranca({ texto: "Oi Maria" });

    expect(texto).toContain("Oi Maria");
    expect(html).toContain("Oi Maria");
  });

  it("não carrega imagem nem arquivo externo", () => {
    /*
     * Imagem remota chega bloqueada por padrão na maioria dos clientes, e um
     * e-mail de cobrança quebrado parece golpe. `<style>` no head o Gmail
     * apaga — por isso tudo é inline.
     */
    const { html } = montarEmailDeCobranca({ texto: "oi" });

    expect(html).not.toMatch(/<img|<link|<script|background-image/i);
  });

  it("preserva a quebra de linha que a loja escreveu", () => {
    const { html } = montarEmailDeCobranca({ texto: "linha 1\nlinha 2" });

    expect(html).toContain("white-space:pre-line");
    expect(html).toContain("linha 1\nlinha 2");
  });
});

describe("o rodapé de descadastro", () => {
  /*
   * Sem link de descadastro, o único botão que o destinatário tem é o de SPAM
   * — e essa métrica derruba a entrega de todo o domínio da loja, inclusive
   * dos e-mails que não são cobrança.
   */
  it("entra no HTML e TAMBÉM no texto puro", () => {
    const url = "https://api.exemplo.com/public/email/descadastro?a=1";

    const { texto, html } = montarEmailDeCobranca({
      texto: "Oi",
      urlDeDescadastro: url
    });

    expect(html).toContain(url);
    // Quem lê em texto puro precisa do link também, senão volta ao spam.
    expect(texto).toContain(url);
  });

  it("sem URL, não sobra rodapé vazio nem link quebrado", () => {
    const { texto, html } = montarEmailDeCobranca({ texto: "Oi" });

    expect(html).not.toContain("Cancelar o recebimento");
    expect(texto).not.toContain("---");
  });
});

describe("o assunto pronto vence o da cobrança", () => {
  /*
   * A felicitação de aniversário reusa este montador. Sem esta porta, ela
   * sairia com o assunto "Lembrete de pagamento" na caixa de entrada do
   * cliente — que foi um defeito real desta implementação, pego antes de subir.
   */
  it("usa o assunto passado, quando quem chama não está cobrando", () => {
    const { assunto } = montarEmailDeCobranca({
      texto: "Parabens!",
      empresaNome: "Loja",
      assunto: "Feliz aniversario! | Loja"
    });

    expect(assunto).toBe("Feliz aniversario! | Loja");
    expect(assunto).not.toContain("pagamento");
  });

  it("assunto vazio cai no da cobrança, e não em string vazia", () => {
    const { assunto } = montarEmailDeCobranca({
      texto: "oi",
      empresaNome: "Loja",
      assunto: "   "
    });

    expect(assunto).toBe("Lembrete de pagamento | Loja");
  });
});
