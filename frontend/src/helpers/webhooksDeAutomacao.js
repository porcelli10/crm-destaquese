/**
 * Espelho de LEITURA da regra que mora em
 * `backend/src/helpers/webhooksDeAutomacao.ts`.
 *
 * Quem decide quais endereços serão chamados é o backend, sempre. Isto aqui
 * existe só para a tela conseguir dizer, no momento em que a pessoa digita, o
 * que vai ser ignorado — sem isso, uma URL com erro de digitação seria
 * descartada em silêncio e o sintoma apareceria dias depois como "configurei o
 * webhook e ele não chama".
 *
 * **Duplicar uma regra é ruim, e aqui é aceitável por causa da assimetria:** se
 * as duas versões um dia divergirem, o pior que acontece é a tela CONTAR
 * errado. Nenhum endereço passa a ser chamado por causa deste arquivo — a
 * chamada é decidida lá. Ao mexer numa ponta, mexa na outra.
 */

export const MAXIMO_DE_WEBHOOKS = 5;

export const lerWebhooksDeAutomacao = (valor) => {
  const pedacos = String(valor ?? "")
    .split(/\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const invalidos = [];
  const vistos = new Set();
  const bons = [];

  pedacos.forEach((pedaco) => {
    if (!/^https?:\/\//i.test(pedaco)) {
      invalidos.push(pedaco);
      return;
    }
    if (vistos.has(pedaco)) return;
    vistos.add(pedaco);
    bons.push(pedaco);
  });

  return {
    urls: bons.slice(0, MAXIMO_DE_WEBHOOKS),
    invalidos,
    cortados: bons.slice(MAXIMO_DE_WEBHOOKS),
  };
};
