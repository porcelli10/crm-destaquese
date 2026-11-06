/*
 * O ícone da extensão abre o painel lateral do Chrome, e a conversa que o
 * WhatsApp Web avisa (conversa.js) fica guardada por aba para o painel ler.
 *
 * O painel é o "Side Panel" do próprio Chrome, e não uma barra enfiada dentro
 * da página do WhatsApp: assim a extensão não depende do HTML do WhatsApp para
 * se desenhar, e uma mudança de layout lá não derruba o painel.
 */

const WHATSAPP = "https://web.whatsapp.com/";

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch(() => {});

const ajustarPainel = (tabId, url) => {
  const noWhatsapp = String(url || "").startsWith(WHATSAPP);
  chrome.sidePanel
    .setOptions({ tabId, path: "painel.html", enabled: noWhatsapp })
    .catch(() => {});
};

chrome.tabs.onUpdated.addListener((tabId, info, tab) => {
  if (info.url || info.status === "complete") ajustarPainel(tabId, tab.url);
});

chrome.tabs.onActivated.addListener(async ({ tabId }) => {
  try {
    const tab = await chrome.tabs.get(tabId);
    ajustarPainel(tabId, tab.url);
  } catch (e) {
    // aba fechou no meio
  }
});

chrome.runtime.onMessage.addListener((msg, remetente) => {
  if (msg && msg.tipo === "conversa" && remetente.tab && remetente.tab.id) {
    chrome.storage.session.set({
      [`conversa:${remetente.tab.id}`]: { ...(msg.conversa || {}), em: Date.now() }
    });
  }
});

chrome.tabs.onRemoved.addListener(tabId => {
  chrome.storage.session.remove(`conversa:${tabId}`);
});
