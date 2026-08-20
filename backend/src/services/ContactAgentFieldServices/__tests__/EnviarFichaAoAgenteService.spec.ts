/*
 * Para onde a ficha é empurrada.
 *
 * O CRM já conhece o endereço do agente, o identificador do cliente lá dentro e
 * o segredo — os três estão dentro do `automationWebhookUrl` que cada empresa
 * já tem configurado. Derivar dali é o que faz esta feature subir sem
 * configurar nada nas 12 empresas ligadas; errar a derivação é o que faz a
 * ficha travar só no CRM, com o agente continuando a perguntar o endereço.
 */
import { derivarUrlDaFicha } from "../EnviarFichaAoAgenteService";

describe("derivarUrlDaFicha", () => {
  it("troca /evento por /ficha e PRESERVA o segredo da query", () => {
    expect(
      derivarUrlDaFicha(
        "https://agente.vercel.app/api/crm/igor/evento?secret=abc123"
      )
    ).toBe("https://agente.vercel.app/api/crm/igor/ficha?secret=abc123");
  });

  it("aguenta a barra no fim", () => {
    expect(derivarUrlDaFicha("https://a.app/api/crm/x/evento/")).toBe(
      "https://a.app/api/crm/x/ficha"
    );
  });

  it("URL que não termina em /evento devolve null", () => {
    // Preferimos não mandar a nada do que mandar para um endereço que não é o
    // do agente: o `motivo` sobe para a tela e a pessoa fica sabendo.
    expect(derivarUrlDaFicha("https://n8n.exemplo.com/webhook/abc")).toBeNull();
    expect(derivarUrlDaFicha("https://a.app/api/crm/x/evento/extra")).toBeNull();
  });

  it("vazio, nulo e não-URL devolvem null", () => {
    expect(derivarUrlDaFicha("")).toBeNull();
    expect(derivarUrlDaFicha(null)).toBeNull();
    expect(derivarUrlDaFicha("   ")).toBeNull();
    expect(derivarUrlDaFicha("evento")).toBeNull();
  });

  // O campo passou a aceitar vários endereços em 2026-08-20. A ficha procura
  // entre eles o do AGENTE, que é o que termina em /evento.
  it("acha o agente no meio da lista, mesmo não sendo o primeiro", () => {
    expect(
      derivarUrlDaFicha(
        "https://n8n.exemplo.com/webhook/abc\nhttps://a.app/api/crm/x/evento?secret=s"
      )
    ).toBe("https://a.app/api/crm/x/ficha?secret=s");
  });

  it("com dois agentes, vence o primeiro escrito", () => {
    expect(
      derivarUrlDaFicha(
        "https://a.app/api/crm/um/evento\nhttps://a.app/api/crm/dois/evento"
      )
    ).toBe("https://a.app/api/crm/um/ficha");
  });

  it("lista sem nenhum /evento continua devolvendo null", () => {
    expect(
      derivarUrlDaFicha("https://n8n.exemplo.com/a\nhttps://bi.exemplo.com/b")
    ).toBeNull();
  });
});
