/*
 * A régua do status de entrega do SMS.
 *
 * O teste que justifica o arquivo é o da ORDEM: a documentação do Dizparos
 * diz que webhook com falha é reprocessado até 3 vezes, com 5 minutos de
 * intervalo. Ou seja, o mesmo evento volta e eventos antigos chegam depois
 * dos novos. Um `novo > atual` puro descartaria toda recusa em silêncio — o
 * defeito de 2026-08-17 nos quatro webhooks de WhatsApp, com a mensagem
 * ficando "enviada" para sempre.
 */
import {
  deveAplicarStatusDeSms,
  ehFalhaDeSms,
  ehHomologacao,
  ehResposta,
  resultadoDoStatus,
  resultadoDoStatusCru,
  rotuloDoStatus,
  rotuloDoTipo,
  statusDoTipo
} from "../statusDeSms";

describe("statusDoTipo", () => {
  it("traduz a família 2000 do Dizparos", () => {
    expect(statusDoTipo(2000)).toBe("enviando");
    expect(statusDoTipo(2001)).toBe("enviado");
    expect(statusDoTipo(2002)).toBe("entregue");
    expect(statusDoTipo(2003)).toBe("nao_entregue");
    expect(statusDoTipo(2004)).toBe("rejeitado");
  });

  /*
   * A família 1000 é OUTRO webhook (o de "inválido"), e o reflexo é tratá-la
   * à parte. Do ponto de vista de quem mandou é a mesma coisa: não chegou e
   * não vai chegar.
   */
  it("a família 1000 (recusa de validação) também é rejeição", () => {
    [1000, 1001, 1002, 1003, 1004, 1005, 1006].forEach(t =>
      expect(statusDoTipo(t)).toBe("rejeitado")
    );
  });

  /* Resposta e homologação NÃO são status de entrega, e não podem virar um. */
  it("3000 e 5000 não são status", () => {
    expect(statusDoTipo(3000)).toBeNull();
    expect(statusDoTipo(5000)).toBeNull();
    expect(ehResposta(3000)).toBe(true);
    expect(ehHomologacao(5000)).toBe(true);
  });

  it("tipo desconhecido devolve nulo em vez de chutar", () => {
    expect(statusDoTipo(2999)).toBeNull();
    expect(statusDoTipo(undefined)).toBeNull();
    expect(statusDoTipo("oi")).toBeNull();
  });

  /* O `type` chega como número no JSON, mas um provedor pode mandar string. */
  it("aceita o tipo como string", () => {
    expect(statusDoTipo("2002")).toBe("entregue");
  });
});

describe("rotuloDoTipo", () => {
  it("usa o rótulo do próprio Dizparos, em português", () => {
    expect(rotuloDoTipo(2002, "delivered")).toBe("Entregue");
    expect(rotuloDoTipo(1004, "blacklist")).toBe("Lista negra");
    expect(rotuloDoTipo(1003, "do_not_disturb")).toBe("Não perturbe");
  });

  /*
   * Tipo novo cai no que ELE mandou. Um provedor acrescenta código sem avisar,
   * e "tipo 5001" na tela diz menos do que a palavra dele.
   */
  it("tipo desconhecido cai no type_description cru", () => {
    expect(rotuloDoTipo(9999, "something_new")).toBe("something_new");
    expect(rotuloDoTipo(9999, "")).toBe("tipo 9999");
  });
});

describe("deveAplicarStatusDeSms", () => {
  it("avança na ordem natural", () => {
    expect(deveAplicarStatusDeSms("aceito", "enviando")).toBe(true);
    expect(deveAplicarStatusDeSms("enviando", "enviado")).toBe(true);
    expect(deveAplicarStatusDeSms("enviado", "entregue")).toBe(true);
  });

  /*
   * O caso que mais acontece: os webhooks chegam fora de ordem, ou o provedor
   * reenvia o de "enviado" depois de o de "entregue" já ter chegado.
   */
  it("nunca retrocede", () => {
    expect(deveAplicarStatusDeSms("entregue", "enviado")).toBe(false);
    expect(deveAplicarStatusDeSms("enviado", "enviando")).toBe(false);
    expect(deveAplicarStatusDeSms("entregue", "entregue")).toBe(false);
  });

  /*
   * A regra que existe por causa do bug de 2026-08-17: a falha chega DEPOIS
   * do "enviado" — o provedor aceita, avisa que enviou, e só então a operadora
   * recusa.
   */
  it("falha VENCE qualquer progresso", () => {
    expect(deveAplicarStatusDeSms("enviado", "nao_entregue")).toBe(true);
    expect(deveAplicarStatusDeSms("entregue", "rejeitado")).toBe(true);
    expect(deveAplicarStatusDeSms("aceito", "rejeitado")).toBe(true);
  });

  /*
   * E é TERMINAL: um "entregue" atrasado não pode apagar o vermelho de uma
   * mensagem que a operadora recusou.
   */
  it("falha é terminal — nada a desfaz, nem outra falha", () => {
    expect(deveAplicarStatusDeSms("nao_entregue", "entregue")).toBe(false);
    expect(deveAplicarStatusDeSms("rejeitado", "enviado")).toBe(false);
    expect(deveAplicarStatusDeSms("nao_entregue", "rejeitado")).toBe(false);
  });

  /*
   * O que torna o webhook idempotente POR CONSTRUÇÃO: reaplicar o mesmo
   * evento, quantas vezes for, não muda nada. A guarda por
   * `webhook_event_id` é economia, não a garantia.
   */
  it("reaplicar o mesmo status não faz nada", () => {
    (["aceito", "enviando", "enviado", "entregue", "nao_entregue", "rejeitado"] as const).forEach(
      s => expect(deveAplicarStatusDeSms(s, s)).toBe(false)
    );
  });
});

describe("resultado, para a tela pintar", () => {
  it("classifica a escala do CRM", () => {
    expect(resultadoDoStatus("entregue")).toBe("entregue");
    expect(resultadoDoStatus("nao_entregue")).toBe("falhou");
    expect(resultadoDoStatus("rejeitado")).toBe("falhou");
    expect(resultadoDoStatus("aceito")).toBe("andamento");
    expect(resultadoDoStatus("enviado")).toBe("andamento");
  });

  /*
   * A mesma pergunta sobre a palavra CRUA da Comtele. A tela escrevia
   * `/deliver/i` em JavaScript — e "Entregue", da nossa escala, não casa com
   * aquilo. Com duas fontes na mesma aba, duas réguas divergiriam na fonte
   * nova, que é justamente a que ninguém olhou ainda.
   */
  it("classifica a palavra crua do provedor, nas duas línguas", () => {
    expect(resultadoDoStatusCru("Delivered")).toBe("entregue");
    expect(resultadoDoStatusCru("Entregue")).toBe("entregue");
    expect(resultadoDoStatusCru("Rejected")).toBe("falhou");
    expect(resultadoDoStatusCru("Não entregue")).toBe("falhou");
    expect(resultadoDoStatusCru("Sent")).toBe("andamento");
    expect(resultadoDoStatusCru("")).toBe("andamento");
    expect(resultadoDoStatusCru(null)).toBe("andamento");
  });
});

describe("ehFalhaDeSms e rotuloDoStatus", () => {
  it("só as duas terminais são falha", () => {
    expect(ehFalhaDeSms("nao_entregue")).toBe(true);
    expect(ehFalhaDeSms("rejeitado")).toBe(true);
    expect(ehFalhaDeSms("aceito")).toBe(false);
    expect(ehFalhaDeSms("entregue")).toBe(false);
  });

  it("`aceito` não é `enviado`, e a tela precisa dizer isso", () => {
    expect(rotuloDoStatus("aceito")).toBe("Aceito pelo provedor");
    expect(rotuloDoStatus("enviado")).toBe("Enviado");
  });
});
