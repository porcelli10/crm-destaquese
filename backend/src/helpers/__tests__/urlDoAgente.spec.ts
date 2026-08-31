import {
  derivarUrlDoAgente,
  derivarUrlsDoAgente,
  ocultarSegredo
} from "../urlDoAgente";

/*
 * A derivação é o que faz a pausa e a ficha custarem ZERO configuração: o
 * endereço do agente e o segredo já estão dentro do webhook de eventos que cada
 * empresa cadastrou. Errar aqui não dá erro — dá uma ação de automação que se
 * move e não faz nada, ou pior, uma chamada para o endereço de outro sistema.
 */
const EVENTO =
  "https://agente-atendimento-whatsapp.vercel.app/api/crm/igor-ibtech/evento?secret=abc123";

describe("derivarUrlDoAgente", () => {
  it("troca o último segmento e PRESERVA a query, que é onde mora o segredo", () => {
    expect(derivarUrlDoAgente(EVENTO, "pausar")).toBe(
      "https://agente-atendimento-whatsapp.vercel.app/api/crm/igor-ibtech/pausar?secret=abc123"
    );
    expect(derivarUrlDoAgente(EVENTO, "retomar")).toContain("secret=abc123");
    expect(derivarUrlDoAgente(EVENTO, "ficha")).toContain("/ficha?");
  });

  /*
   * A lista tem n8n, BI, webhook de log. Nenhum deles tem rota de pausa.
   * Casar por "contém /api/crm/" pegaria endereço parecido de outro sistema;
   * exigir o último segmento exato é a assinatura do agente.
   */
  it("ignora endereço que não termina em /evento", () => {
    expect(derivarUrlDoAgente("https://n8n.exemplo.com/webhook/abc", "pausar")).toBeNull();
    expect(
      derivarUrlDoAgente("https://x.com/api/crm/cliente/eventos", "pausar")
    ).toBeNull();
    expect(derivarUrlDoAgente("nao-e-url", "pausar")).toBeNull();
    expect(derivarUrlDoAgente("", "pausar")).toBeNull();
    expect(derivarUrlDoAgente(null, "pausar")).toBeNull();
  });

  it("tolera barra sobrando no fim", () => {
    expect(
      derivarUrlDoAgente("https://x.com/api/crm/c/evento/", "pausar")
    ).toBe("https://x.com/api/crm/c/pausar");
  });

  it("aceita o texto cru com vários endereços separados por espaço", () => {
    const cru = `https://n8n.exemplo.com/webhook/abc ${EVENTO}`;
    expect(derivarUrlDoAgente(cru, "pausar")).toContain("/pausar?");
  });

  it("fica com o PRIMEIRO derivável", () => {
    const outro = "https://outro.app/api/crm/segundo/evento";
    expect(derivarUrlDoAgente([EVENTO, outro], "pausar")).toContain(
      "igor-ibtech"
    );
  });
});

describe("derivarUrlsDoAgente", () => {
  /*
   * A pausa precisa de TODOS, e é o oposto da ficha (que fica com um).
   *
   * A ficha é do CONTATO e a memória do agente é por telefone, então basta um.
   * A pausa chega restringida à conexão do atendimento, e nessa lista pode
   * haver mais de um agente — pausar em um só deixa o outro respondendo por
   * cima do atendente.
   */
  it("devolve todos os deriváveis, descartando o resto", () => {
    const lista = [
      "https://n8n.exemplo.com/webhook/abc",
      EVENTO,
      "https://outro.app/api/crm/segundo/evento"
    ];
    expect(derivarUrlsDoAgente(lista, "pausar")).toEqual([
      "https://agente-atendimento-whatsapp.vercel.app/api/crm/igor-ibtech/pausar?secret=abc123",
      "https://outro.app/api/crm/segundo/pausar"
    ]);
  });

  it("não repete o mesmo destino — seria a ordem entregue duas vezes", () => {
    expect(derivarUrlsDoAgente([EVENTO, EVENTO], "pausar")).toHaveLength(1);
  });

  it("lista sem agente nenhum devolve vazio", () => {
    expect(
      derivarUrlsDoAgente(["https://n8n.exemplo.com/webhook/abc"], "pausar")
    ).toEqual([]);
  });
});

describe("ocultarSegredo", () => {
  /*
   * O `DispatchAutomationWebhook` loga a URL inteira, e o `?secret=` aparece em
   * texto puro nos logs de produção — dá para lê-lo num `docker service logs`.
   * O host e o caminho já dizem qual destino falhou, que é para o que o log
   * serve.
   */
  it("tira o segredo e mantém o que identifica o destino", () => {
    const escondido = ocultarSegredo(EVENTO);
    expect(escondido).not.toContain("abc123");
    expect(escondido).toContain("secret=***");
    expect(escondido).toContain("igor-ibtech");
  });

  it("não inventa parâmetro em URL que não tem segredo", () => {
    expect(ocultarSegredo("https://x.com/api/crm/c/evento")).toBe(
      "https://x.com/api/crm/c/evento"
    );
  });

  it("devolve como veio o que não dá para interpretar", () => {
    // Log com endereço estranho é melhor que log com string vazia.
    expect(ocultarSegredo("nao-e-url")).toBe("nao-e-url");
  });
});
