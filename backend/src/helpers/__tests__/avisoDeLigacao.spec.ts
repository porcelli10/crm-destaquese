/*
 * O aviso que leva o número do lead para o celular.
 *
 * Dois testes justificam o arquivo:
 *
 * 1. **O corpo é SÓ o número.** Um toque longo na notificação copia o corpo
 *    inteiro; com o nome junto, o que vai para a área de transferência é uma
 *    frase, e a pessoa tem de editar o texto dentro do discador — que é
 *    exatamente o trabalho que este recurso veio tirar.
 * 2. **O IGSID do Instagram não é telefone.** Ele tem 17 dígitos e passaria
 *    por "número" numa conferência frouxa. Aqui o estrago seria visível: a
 *    notificação chega, a pessoa aperta ligar, e o discador abre com algo que
 *    não existe.
 */
import {
  comNonoDigito,
  DIGITOS_MAXIMOS,
  ehNumeroDiscavel,
  montarAvisoDeLigacao,
  paraDiscagem,
  paraLeitura
} from "../avisoDeLigacao";

describe("ehNumeroDiscavel", () => {
  it("aceita telefone brasileiro com e sem o 9", () => {
    expect(ehNumeroDiscavel("5511915656962")).toBe(true);
    expect(ehNumeroDiscavel("559233008264")).toBe(true);
    expect(ehNumeroDiscavel("11915656962")).toBe(true);
  });

  it("aceita internacional dentro do E.164", () => {
    expect(ehNumeroDiscavel("14155552671")).toBe(true);
    expect(ehNumeroDiscavel("+351912345678")).toBe(true);
  });

  /*
   * O caso que motiva a régua. E.164 cabe em 15 dígitos; 17 não é telefone
   * em país nenhum.
   */
  it("RECUSA o IGSID do Instagram, de 17 dígitos", () => {
    expect(ehNumeroDiscavel("17841449794283839")).toBe(false);
    expect("17841449794283839".length).toBeGreaterThan(DIGITOS_MAXIMOS);
  });

  it("recusa cadastro pela metade e vazio", () => {
    expect(ehNumeroDiscavel("9156")).toBe(false);
    expect(ehNumeroDiscavel("")).toBe(false);
    expect(ehNumeroDiscavel(null)).toBe(false);
    expect(ehNumeroDiscavel(undefined)).toBe(false);
  });

  it("ignora pontuação ao contar", () => {
    expect(ehNumeroDiscavel("+55 (11) 91565-6962")).toBe(true);
  });
});

describe("paraDiscagem e paraLeitura", () => {
  it("a discagem é só dígitos com o + (o tel: precisa dele)", () => {
    expect(paraDiscagem("+55 (11) 91565-6962")).toBe("+5511915656962");
  });

  it("a leitura agrupa o número brasileiro, com e sem o 9", () => {
    expect(paraLeitura("5511915656962")).toBe("+55 11 91565-6962");
    expect(paraLeitura("559233008264")).toBe("+55 92 3300-8264");
  });

  /*
   * Número estrangeiro sai sem agrupamento: um espaço no lugar errado
   * atrapalha justamente quem vai ditá-lo ao telefone.
   */
  it("não inventa agrupamento para número de fora", () => {
    expect(paraLeitura("14155552671")).toBe("+14155552671");
    expect(paraLeitura("351912345678")).toBe("+351912345678");
  });
});

describe("montarAvisoDeLigacao", () => {
  const aviso = montarAvisoDeLigacao({
    nome: "Carlos Silva",
    numero: "5511915656962",
    urlDoTicket: "https://atende.exemplo.com.br/tickets/abc-123"
  });

  /*
   * O teste central: o corpo é o número e MAIS NADA. Conferido contra o ntfy
   * real — o endpoint `/raw` de um tópico devolve exatamente este texto.
   */
  it("o corpo é SÓ o número", () => {
    expect(aviso.message).toBe("+55 11 91565-6962");
    expect(aviso.message).not.toMatch(/Carlos/);
  });

  it("o nome vai no título", () => {
    expect(aviso.title).toBe("Carlos Silva");
  });

  /*
   * Título vazio some no meio das outras notificações na tela de bloqueio.
   * Repetir o número diz mais do que "Contato".
   */
  it("sem nome, o título repete o número em vez de ficar vazio", () => {
    expect(montarAvisoDeLigacao({ numero: "5511915656962" }).title).toBe(
      "+55 11 91565-6962"
    );
    expect(
      montarAvisoDeLigacao({ nome: "   ", numero: "5511915656962" }).title
    ).toBe("+55 11 91565-6962");
  });

  /*
   * O `tel:` é o teste que pegou um defeito real antes de subir: sem o
   * esquema, o `Click` e a URL da ação viram um texto que não é URL, e tocar
   * na notificação não faz nada. Foi com `tel:` que o formato passou no ntfy
   * de verdade.
   */
  it("tocar na notificação abre o discador, COM o esquema tel:", () => {
    expect(aviso.click).toBe("tel:+5511915656962");
  });

  it("oferece Ligar e Abrir no CRM, nesta ordem", () => {
    expect(aviso.actions).toBe(
      "view, Ligar, tel:+5511915656962; view, Abrir no CRM, https://atende.exemplo.com.br/tickets/abc-123"
    );
  });

  /*
   * Sem `FRONTEND_URL` quem chama passa nulo, e o botão simplesmente não é
   * oferecido — em vez de sair apontando para `undefined/tickets/...`. Mesma
   * régua do `{{link}}` da O.S.
   */
  it("sem a URL do ticket, sobra só o Ligar", () => {
    const sem = montarAvisoDeLigacao({
      nome: "Carlos",
      numero: "5511915656962",
      urlDoTicket: null
    });
    expect(sem.actions).toBe("view, Ligar, tel:+5511915656962");
    expect(sem.actions).not.toMatch(/CRM/);
  });
});

describe("comNonoDigito", () => {
  it("acrescenta o 9 no celular de 8 dígitos", () => {
    expect(comNonoDigito("1187654321")).toBe("5511987654321");
    expect(comNonoDigito("55 11 8765-4321")).toBe("5511987654321");
  });

  it("não mexe em quem já tem o 9", () => {
    expect(comNonoDigito("5511987654321")).toBe("5511987654321");
    expect(comNonoDigito("+55 11 98765-4321")).toBe("5511987654321");
  });

  it("deixa o FIXO intacto — é o que o filtro [6789] protege", () => {
    expect(comNonoDigito("1134567890")).toBe("551134567890");
    expect(comNonoDigito("5511 2345-6789")).toBe("551123456789");
  });

  it("remove 0055 e o zero da frente", () => {
    expect(comNonoDigito("005511987654321")).toBe("5511987654321");
    expect(comNonoDigito("011987654321")).toBe("5511987654321");
  });

  it("devolve os dígitos crus quando não é um número brasileiro", () => {
    expect(comNonoDigito("87654321")).toBe("87654321");
    expect(comNonoDigito("")).toBe("");
  });

  it("o corpo lido e o tel: discado mostram o MESMO número", () => {
    const aviso = montarAvisoDeLigacao({ nome: "Ana", numero: "1187654321" });
    expect(aviso.message).toBe("+55 11 98765-4321");
    expect(aviso.click).toBe("tel:+5511987654321");
  });
});
