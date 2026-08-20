import {
  lerWebhooksDeAutomacao,
  webhooksDeAutomacao,
  MAXIMO_DE_WEBHOOKS
} from "../webhooksDeAutomacao";

// O valor real de todas as 16 empresas ligadas em 2026-08-20.
const AGENTE =
  "https://agente-atendimento-whatsapp.vercel.app/api/crm/luiz-jacell-smart/evento?secret=2dd23d";
const N8N = "https://n8n.exemplo.com/webhook/abc";

describe("lerWebhooksDeAutomacao", () => {
  it("uma URL só continua valendo — é o que está no banco hoje", () => {
    expect(webhooksDeAutomacao(AGENTE)).toEqual([AGENTE]);
  });

  it("separa por quebra de linha", () => {
    expect(webhooksDeAutomacao(`${AGENTE}\n${N8N}`)).toEqual([AGENTE, N8N]);
  });

  it("separa por espaço e tabulação, porque URL válida não tem espaço", () => {
    expect(webhooksDeAutomacao(`${AGENTE} ${N8N}`)).toEqual([AGENTE, N8N]);
    expect(webhooksDeAutomacao(`${AGENTE}\t${N8N}`)).toEqual([AGENTE, N8N]);
  });

  it("NÃO separa por vírgula — vírgula é caractere legal numa query string", () => {
    const comVirgula = "https://x.com/hook?tags=a,b,c";
    expect(webhooksDeAutomacao(comVirgula)).toEqual([comVirgula]);
  });

  it("aguenta linhas em branco e espaço sobrando", () => {
    expect(webhooksDeAutomacao(`\n  ${AGENTE}  \n\n   ${N8N}\n  `)).toEqual([
      AGENTE,
      N8N
    ]);
  });

  it("descarta o que não é http(s) e devolve o descartado, para a tela avisar", () => {
    const { urls, invalidos } = lerWebhooksDeAutomacao(
      `${AGENTE}\nagente.vercel.app/api\nftp://x.com\n${N8N}`
    );
    expect(urls).toEqual([AGENTE, N8N]);
    expect(invalidos).toEqual(["agente.vercel.app/api", "ftp://x.com"]);
  });

  it("não repete o mesmo endereço — repetido é o agente respondendo duas vezes", () => {
    expect(webhooksDeAutomacao(`${AGENTE}\n${AGENTE}\n${N8N}`)).toEqual([
      AGENTE,
      N8N
    ]);
  });

  it("preserva a ordem em que foram escritos", () => {
    expect(webhooksDeAutomacao(`${N8N}\n${AGENTE}`)).toEqual([N8N, AGENTE]);
  });

  it(`corta no ${MAXIMO_DE_WEBHOOKS}º e diz quais ficaram de fora`, () => {
    const muitos = Array.from(
      { length: MAXIMO_DE_WEBHOOKS + 2 },
      (_, i) => `https://destino-${i}.com/hook`
    );
    const { urls, cortados } = lerWebhooksDeAutomacao(muitos.join("\n"));

    expect(urls).toHaveLength(MAXIMO_DE_WEBHOOKS);
    expect(cortados).toEqual([
      `https://destino-${MAXIMO_DE_WEBHOOKS}.com/hook`,
      `https://destino-${MAXIMO_DE_WEBHOOKS + 1}.com/hook`
    ]);
  });

  it("vazio, nulo e só espaço devolvem lista vazia", () => {
    expect(webhooksDeAutomacao("")).toEqual([]);
    expect(webhooksDeAutomacao(null)).toEqual([]);
    expect(webhooksDeAutomacao(undefined)).toEqual([]);
    expect(webhooksDeAutomacao("   \n  ")).toEqual([]);
  });
});
