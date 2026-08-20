/**
 * O campo "URL do webhook de automação (IA)" aceita MAIS DE UM endereço.
 *
 * Ele nasceu com um só, e o valor de todas as 16 empresas ligadas hoje é uma
 * URL única apontando para o agente
 * (`.../api/crm/<cliente>/evento?secret=...`). Passou a caber mais de um para o
 * caso de o mesmo evento precisar chegar a dois lugares — o agente e um n8n,
 * por exemplo — sem obrigar ninguém a escolher.
 *
 * Este arquivo é a implementação ÚNICA de "quais são os webhooks desta
 * empresa". Quem lê o campo são dois: o `DispatchAutomationWebhook`, que
 * dispara os eventos, e o `EnviarFichaAoAgenteService`, que deriva dele o
 * endereço da ficha. Com dois parsers, um aceitaria um endereço que o outro
 * descarta — e a divergência apareceria como "o agente recebe o evento mas não
 * recebe a ficha", longe da causa.
 *
 * ## Separador é ESPAÇO EM BRANCO, não vírgula
 *
 * Quebra de linha, espaço ou tabulação. Vírgula não, porque vírgula é
 * caractere legal dentro de uma query string, e um separador que também pode
 * fazer parte do valor parte a URL de alguém no meio, em silêncio. Espaço não
 * tem esse problema: URL válida não tem espaço sem codificar.
 *
 * ## O teto existe porque `message.received` é caminho quente
 *
 * Toda mensagem recebida vira um POST por webhook configurado. Medido na
 * produção em 2026-08-20: **4.333 mensagens recebidas em 24h**. Com cinco
 * endereços isso já são ~21 mil requisições por dia; sem teto, um `Ctrl+V`
 * distraído multiplicaria o tráfego de saída do CRM inteiro por causa de uma
 * caixa de texto.
 *
 * **O corte não é silencioso.** O que passa do teto volta em `cortados`, para
 * o log e para a tela dizerem o que ficou de fora — um teto que descarta calado
 * se lê como "configurei e não funciona".
 */

export const MAXIMO_DE_WEBHOOKS = 5;

export interface WebhooksDeAutomacao {
  /** Os que valem, na ordem em que foram escritos e sem repetição. */
  urls: string[];
  /** Pedaços que não são `http(s)://…` — provavelmente lixo colado junto. */
  invalidos: string[];
  /** URLs boas que passaram do teto e NÃO serão chamadas. */
  cortados: string[];
}

export const lerWebhooksDeAutomacao = (
  valor?: string | null
): WebhooksDeAutomacao => {
  const pedacos = String(valor ?? "")
    .split(/\s+/)
    .map(p => p.trim())
    .filter(Boolean);

  const invalidos: string[] = [];
  const vistos = new Set<string>();
  const bons: string[] = [];

  pedacos.forEach(pedaco => {
    if (!/^https?:\/\//i.test(pedaco)) {
      invalidos.push(pedaco);
      return;
    }
    // Repetido é evento entregue duas vezes ao mesmo destino: o agente
    // responderia duas vezes a mesma mensagem do cliente.
    if (vistos.has(pedaco)) return;
    vistos.add(pedaco);
    bons.push(pedaco);
  });

  return {
    urls: bons.slice(0, MAXIMO_DE_WEBHOOKS),
    invalidos,
    cortados: bons.slice(MAXIMO_DE_WEBHOOKS)
  };
};

/** Atalho para quem só quer a lista. */
export const webhooksDeAutomacao = (valor?: string | null): string[] =>
  lerWebhooksDeAutomacao(valor).urls;
