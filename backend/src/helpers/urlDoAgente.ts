import { webhooksDeAutomacao } from "./webhooksDeAutomacao";

/**
 * Deriva um endereço do agente de IA a partir do webhook de EVENTOS.
 *
 * O CRM nunca guardou o endereço do agente separadamente, e não precisa: ele
 * está inteiro dentro do webhook de automação que cada empresa já cadastrou —
 * `https://…/api/crm/<cliente>/evento?secret=…`. Trocando o último segmento
 * saem as outras rotas do mesmo agente:
 *
 * | segmento | para quê |
 * |---|---|
 * | `evento` | o que já existe: pausa/retoma pelos eventos do ticket |
 * | `ficha` | a ficha do cliente (2026-08-20) |
 * | `pausar` / `retomar` | pausar o agente num lead (2026-08-31) |
 *
 * **O segredo vem junto de graça**, porque ele mora na query string e trocar o
 * `pathname` não a toca. É o que faz este caminho custar zero configuração nas
 * empresas já ligadas — e é também por isso que o valor tem de continuar fora
 * de `Settings`: `GET /settings` devolve tudo para qualquer usuário logado, e
 * quem tem esse segredo fala com o agente em nome da empresa.
 *
 * ## Só o que termina em `/evento`
 *
 * A lista pode ter um n8n, um BI, um webhook de log. Nenhum deles tem rota de
 * ficha ou de pausa. Casar por "contém `/api/crm/`" pegaria endereço parecido
 * de outro sistema; exigir o último segmento exato é a assinatura do agente.
 *
 * Devolve `null` para o que não reconhece — quem chama decide o que fazer com
 * isso, em vez de receber uma URL montada em cima de um palpite.
 */
const derivarDeUm = (webhookDeEventos: string, rota: string): string | null => {
  try {
    const url = new URL(webhookDeEventos);
    const partes = url.pathname.replace(/\/+$/, "").split("/");
    if (partes[partes.length - 1] !== "evento") return null;
    partes[partes.length - 1] = rota;
    url.pathname = partes.join("/");
    return url.toString();
  } catch {
    return null;
  }
};

/**
 * O PRIMEIRO endereço derivável da lista, ou `null`.
 *
 * Aceita a lista pronta (é assim que quem lê a tabela chama) ou o texto cru com
 * vários endereços — o formato do campo antigo, e o que os testes usam. Sem os
 * dois, quem já tem a lista teria de juntá-la num texto só para o helper tornar
 * a separá-la.
 */
export const derivarUrlDoAgente = (
  webhookDeEventos: string | string[] | null | undefined,
  rota: string
): string | null => {
  const candidatos = Array.isArray(webhookDeEventos)
    ? webhookDeEventos
    : webhooksDeAutomacao(webhookDeEventos);

  for (const candidato of candidatos) {
    const derivada = derivarDeUm(String(candidato ?? "").trim(), rota);
    if (derivada) return derivada;
  }
  return null;
};

/**
 * TODOS os endereços deriváveis, e não só o primeiro.
 *
 * A ficha fica com um só de propósito — ela é do CONTATO, e a memória do agente
 * é por telefone. A **pausa** é outra coisa: ela precisa alcançar o agente
 * daquela CONEXÃO, e quem chama já restringiu a lista a ela
 * (`webhooksParaAConexao`). Restringida assim, a lista pode legitimamente ter
 * mais de um agente, e pausar em um e não no outro deixaria o robô respondendo
 * por cima — que é exatamente o defeito que a tabela por conexão veio corrigir.
 */
/**
 * A URL sem o segredo, para poder ir ao log.
 *
 * O `DispatchAutomationWebhook` loga a URL inteira, e o `?secret=` aparece em
 * texto puro nos logs de produção — dá para lê-lo num `docker service logs`.
 * O host e o caminho já respondem "qual destino falhou?", que é para o que o
 * log serve; o segredo não acrescenta nada ali e sai.
 *
 * O que não dá para interpretar como URL volta como veio: um log é melhor com
 * um endereço estranho do que com uma string vazia.
 */
export const ocultarSegredo = (endereco: string): string => {
  try {
    const url = new URL(endereco);
    if (url.searchParams.has("secret")) url.searchParams.set("secret", "***");
    return url.toString();
  } catch {
    return endereco;
  }
};

export const derivarUrlsDoAgente = (
  webhookDeEventos: string | string[] | null | undefined,
  rota: string
): string[] => {
  const candidatos = Array.isArray(webhookDeEventos)
    ? webhookDeEventos
    : webhooksDeAutomacao(webhookDeEventos);

  const vistos = new Set<string>();
  const derivadas: string[] = [];

  candidatos.forEach(candidato => {
    const derivada = derivarDeUm(String(candidato ?? "").trim(), rota);
    // Repetido é a mesma ordem entregue duas vezes ao mesmo agente.
    if (!derivada || vistos.has(derivada)) return;
    vistos.add(derivada);
    derivadas.push(derivada);
  });

  return derivadas;
};
