import {
  MENSAGEM_PADRAO,
  diasEmAtraso,
  formatarVencimento,
  lerModeloDeCobranca,
  renderizarCobranca,
  variaveisDaCobranca
} from "../mensagemDeCobranca";
import { contarSms } from "../smsSegments";

const EM_SP = new Date("2026-08-28T12:00:00Z");

describe("o vencimento nunca anda um dia para trás", () => {
  /*
   * `dueDate` é DATEONLY. `new Date("2026-08-06")` é meia-noite UTC, e o
   * container roda em UTC enquanto a loja vive em UTC-3: formatado pelo fuso
   * local, o dia 6 vira 5. O cliente receberia a cobrança com a data errada e
   * ninguém acharia o defeito, porque a data está certa no banco e na tela.
   */
  it("formata a string DATEONLY sem passar por Date", () => {
    expect(formatarVencimento("2026-08-06")).toBe("06/08/2026");
    expect(formatarVencimento("2026-01-01")).toBe("01/01/2026");
    expect(formatarVencimento("2026-12-31")).toBe("31/12/2026");
  });

  it("aceita um Date e continua no dia certo", () => {
    expect(formatarVencimento(new Date("2026-08-06T00:00:00Z"))).toBe("06/08/2026");
  });

  it("sem vencimento diz 'a combinar', nunca uma data inventada", () => {
    expect(formatarVencimento(null)).toBe("a combinar");
    expect(formatarVencimento("")).toBe("a combinar");
    expect(formatarVencimento("qualquer coisa")).toBe("a combinar");
  });
});

describe("dias em atraso", () => {
  it("conta os dias corridos desde o vencimento", () => {
    expect(diasEmAtraso("2026-08-21", EM_SP)).toBe(7);
    expect(diasEmAtraso("2026-08-27", EM_SP)).toBe(1);
  });

  it("vence HOJE é zero, não um", () => {
    expect(diasEmAtraso("2026-08-28", EM_SP)).toBe(0);
  });

  it("o que ainda não venceu tem atraso ZERO, nunca negativo", () => {
    /*
     * "-3 dias em atraso" diria o oposto do que acontece, e a frase sai para o
     * cliente exatamente assim.
     */
    expect(diasEmAtraso("2026-09-10", EM_SP)).toBe(0);
  });

  it("sem vencimento é zero", () => {
    expect(diasEmAtraso(null, EM_SP)).toBe(0);
  });
});

describe("as variáveis", () => {
  it("formata o valor em real brasileiro", () => {
    const v = variaveisDaCobranca({ valor: 1000 });
    expect(v.valor).toBe("R$ 1.000,00");
  });

  /*
   * O espaco do "R$" e COMUM, e isso e dinheiro (2026-09-25).
   *
   * `toLocaleString` com `style: "currency"` separa o simbolo do numero com
   * **U+00A0**, que nao existe no alfabeto GSM-03.38: ele joga a mensagem
   * inteira para UCS-2, onde o segmento cai de 160 para 70 caracteres — toda
   * cobranca por SMS com `{{valor}}` custava o DOBRO.
   *
   * O sintoma estava anotado no TESTE, e nao corrigido no codigo: esta mesma
   * comparacao fazia `.replace(/ /g, " ")` antes de conferir. Por isso
   * passou despercebido.
   */
  it("o espaco do R$ nao e o nao-quebravel — ele dobraria o custo do SMS", () => {
    const v = variaveisDaCobranca({ valor: 1000 });

    expect(v.valor).not.toContain(" ");
    expect(v.valor.charCodeAt(2)).toBe(32);
  });

  it("a mensagem renderizada conta como GSM, e nao unicode", () => {
    const texto = renderizarCobranca("Lembrete: {{valor}} vence {{vencimento}}.", {
      valor: 100,
      vencimento: "2026-09-30"
    });

    expect(contarSms(texto).alfabeto).toBe("gsm");
    expect(contarSms(texto).segmentos).toBe(1);
  });

  it("valor ausente vira R$ 0,00, não 'NaN'", () => {
    expect(variaveisDaCobranca({ valor: null }).valor).toContain("0,00");
    expect(variaveisDaCobranca({ valor: "abc" }).valor).toContain("0,00");
  });

  it("o primeiro nome é só o primeiro", () => {
    expect(variaveisDaCobranca({ clienteNome: "Maria da Silva" }).primeiroNome).toBe("Maria");
    expect(variaveisDaCobranca({ clienteNome: "  Ana  " }).primeiroNome).toBe("Ana");
    expect(variaveisDaCobranca({ clienteNome: null }).primeiroNome).toBe("");
  });
});

describe("renderizar", () => {
  const dados = {
    clienteNome: "Erick Souza",
    valor: 120,
    vencimento: "2026-08-06",
    descricao: "vidro Infinix smart 8 pro",
    empresaNome: "Word Tech",
    hoje: EM_SP
  };

  it("troca os marcadores conhecidos", () => {
    const texto = renderizarCobranca(
      "{{primeiroNome}}, {{valor}} vence {{vencimento}} ({{descricao}}) - {{empresa}}",
      dados
    );
    expect(texto.replace(/\u00a0/g, " ")).toBe(
      "Erick, R$ 120,00 vence 06/08/2026 (vidro Infinix smart 8 pro) - Word Tech"
    );
  });

  it("marcador DESCONHECIDO fica como está", () => {
    /*
     * Apagá-lo deixaria uma frase que parece pronta e não está — a mesma
     * decisão da prévia do template, onde a variável em branco continua
     * aparecendo como {{n}}.
     */
    expect(renderizarCobranca("oi {{sobrenome}}", dados)).toBe("oi {{sobrenome}}");
  });

  it("é idempotente: render de texto já renderizado não muda nada", () => {
    /*
     * O serviço renderiza de novo o que a prévia já renderizou, para cobrir
     * quem editou o texto no modal e digitou uma variável à mão. Isso só é
     * seguro porque rodar duas vezes é igual a rodar uma.
     */
    const uma = renderizarCobranca("{{primeiroNome}} deve {{valor}}", dados);
    expect(renderizarCobranca(uma, dados)).toBe(uma);
  });

  it("aceita espaço dentro das chaves", () => {
    expect(renderizarCobranca("{{ primeiroNome }}", dados)).toBe("Erick");
  });
});

describe("o modelo padrão", () => {
  it("não tem acento — um só dobraria o preço do SMS", () => {
    /*
     * Um caractere fora do GSM-03.38 joga a mensagem inteira para UCS-2, onde
     * o segmento cai de 160 para 70 caracteres. O padrão vai para todas as
     * lojas; se ele custar o dobro, o custo é de todas.
     */
    expect(MENSAGEM_PADRAO).not.toMatch(/[^\u0000-\u007F]/);
  });

  it("texto em branco cai no padrão, nunca em mensagem vazia", () => {
    expect(lerModeloDeCobranca("")).toBe(MENSAGEM_PADRAO);
    expect(lerModeloDeCobranca("   ")).toBe(MENSAGEM_PADRAO);
    expect(lerModeloDeCobranca(null)).toBe(MENSAGEM_PADRAO);
  });

  it("texto da loja vence o padrão", () => {
    expect(lerModeloDeCobranca("cobra ai")).toBe("cobra ai");
  });
});
