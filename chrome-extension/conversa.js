/*
 * Lê QUAL conversa está aberta no WhatsApp Web e avisa o painel.
 *
 * Só leitura, e o mínimo: o título do cabeçalho e, quando dá para achar, o
 * telefone. A extensão nunca clica, nunca digita e nunca envia nada pelo
 * WhatsApp — automatizar o WhatsApp Web é o que leva o número a ser bloqueado.
 *
 * De onde sai o telefone, em ordem:
 *  1. O `data-id` das mensagens da conversa, que traz o jid
 *     ("false_5592994013297@c.us_3EB0…"). Conversa com @lid (o WhatsApp
 *     esconde o número) não tem como dar o telefone por aqui.
 *  2. O título do cabeçalho quando ele É o número (contato não salvo no
 *     celular: "+55 92 99401-3297").
 * Sem nenhum dos dois, vai só o título, e o painel oferece a busca de cliente
 * (e lembra a escolha para aquele título).
 *
 * O WhatsApp Web muda o HTML sem aviso. Se isto parar de achar a conversa, o
 * painel continua funcionando pela busca — é por isso que a busca existe.
 */

(() => {
  // Injetado de novo pelo painel (aba aberta antes da instalação): não duplica.
  if (window.__destaqueseConversa) return;
  window.__destaqueseConversa = true;

  const JID = /(?:^|_)(\d{10,15})@(?:c\.us|s\.whatsapp\.net)(?:_|$)/;
  const LID = /(?:^|_)(\d{6,20})@lid(?:_|$)/;

  /*
   * O WhatsApp esconde o número na maioria das conversas: o id vem como
   * "@lid", um código interno. O próprio WhatsApp Web guarda, no IndexedDB
   * dele ("model-storage" › "contact"), o contato com o id e, quando conhece,
   * o número (`phoneNumber`). Lemos de lá — só leitura, nunca escrita.
   *
   * Pode parar de funcionar se o WhatsApp mudar esse banco; aí o painel cai na
   * busca pelo nome, que não depende disto.
   */
  let contatosDoWhatsapp = null; // { porId: Map, lidoEm }

  const abrirBancoDoWhatsapp = async () => {
    // `open` sem versão CRIARIA o banco vazio se ele não existisse: conferimos antes.
    if (indexedDB.databases) {
      const lista = await indexedDB.databases();
      if (!lista.some(d => d.name === "model-storage")) return null;
    }
    return new Promise(resolve => {
      const pedido = indexedDB.open("model-storage");
      pedido.onsuccess = () => resolve(pedido.result);
      pedido.onerror = () => resolve(null);
      pedido.onupgradeneeded = () => {
        // não existia: desiste sem criar nada
        pedido.transaction.abort();
        resolve(null);
      };
    });
  };

  const carregarContatosDoWhatsapp = async () => {
    if (contatosDoWhatsapp && Date.now() - contatosDoWhatsapp.lidoEm < 60000) {
      return contatosDoWhatsapp;
    }
    const banco = await abrirBancoDoWhatsapp().catch(() => null);
    if (!banco) return null;
    try {
      if (!banco.objectStoreNames.contains("contact")) return null;
      const todos = await new Promise((resolve, reject) => {
        const req = banco.transaction("contact", "readonly").objectStore("contact").getAll();
        req.onsuccess = () => resolve(req.result || []);
        req.onerror = () => reject(req.error);
      });
      const porId = new Map();
      for (const c of todos) {
        if (c && c.id) porId.set(String(c.id), c);
      }
      contatosDoWhatsapp = { porId, todos, lidoEm: Date.now() };
      return contatosDoWhatsapp;
    } catch (e) {
      return null;
    } finally {
      banco.close();
    }
  };

  const numeroDoId = id => {
    const m = /^(\d{10,15})@(?:c\.us|s\.whatsapp\.net)$/.exec(String(id || ""));
    return m ? m[1] : null;
  };

  const telefonePeloBanco = async (lid, titulo) => {
    const base = await carregarContatosDoWhatsapp();
    if (!base) return null;
    if (lid) {
      const c = base.porId.get(`${lid}@lid`);
      const n = c && (numeroDoId(c.phoneNumber) || numeroDoId(c.phoneNumberId));
      if (n) return n;
      // Às vezes é o contato do número que aponta para o lid.
      for (const outro of base.todos) {
        if (String(outro.lid || outro.lidId || "") === `${lid}@lid`) {
          const n2 = numeroDoId(outro.id);
          if (n2) return n2;
        }
      }
    }
    if (titulo) {
      const alvo = titulo.trim().toLowerCase();
      const achados = base.todos.filter(c =>
        [c.name, c.shortName, c.pushname, c.verifiedName]
          .some(v => v && String(v).trim().toLowerCase() === alvo)
      );
      const numeros = [
        ...new Set(
          achados
            .map(c => numeroDoId(c.id) || numeroDoId(c.phoneNumber))
            .filter(Boolean)
        )
      ];
      // Dois contatos com o mesmo nome: não adivinha.
      if (numeros.length === 1) return numeros[0];
    }
    return null;
  };

  const digitos = v => String(v || "").replace(/\D/g, "");

  const pareceTelefone = texto => {
    const limpo = String(texto || "").trim();
    return /^\+?[\d\s().-]{10,22}$/.test(limpo) && digitos(limpo).length >= 10;
  };

  const lerConversa = () => {
    const principal = document.querySelector("#main");
    if (!principal) return null;

    const cabecalho = principal.querySelector("header");
    let titulo = "";
    if (cabecalho) {
      // O WhatsApp troca o HTML sem aviso: várias tentativas, da mais
      // específica para a mais genérica.
      const candidatos = [
        "[data-testid='conversation-info-header-chat-title']",
        "span[dir='auto'][title]",
        "span[title]",
        "span[dir='auto']",
        "div[role='button'] span"
      ];
      for (const sel of candidatos) {
        const n = cabecalho.querySelector(sel);
        const t = n && (n.getAttribute("title") || n.textContent || "").trim();
        if (t) {
          titulo = t;
          break;
        }
      }
    }
    titulo = titulo.trim();

    let telefone = null;
    let lid = null;
    const comId = principal.querySelectorAll("[data-id]");
    for (let i = comId.length - 1; i >= 0 && !telefone; i--) {
      const id = comId[i].getAttribute("data-id") || "";
      const m = JID.exec(id);
      if (m) telefone = m[1];
      else if (!lid) {
        const l = LID.exec(id);
        if (l) lid = l[1];
      }
    }
    if (!telefone && pareceTelefone(titulo)) telefone = digitos(titulo);

    const grupo = !!principal.querySelector("[data-id*='@g.us']");

    if (!titulo && !telefone) return null;
    return { titulo, telefone, grupo, lid };
  };

  // A leitura completa: o que a página mostra e, sem número, o banco do WhatsApp.
  const lerConversaCompleta = async () => {
    const c = lerConversa();
    if (!c || c.telefone || c.grupo) return c;
    try {
      const n = await telefonePeloBanco(c.lid, c.titulo);
      if (n) return { ...c, telefone: n };
    } catch (e) {
      // segue sem número: o painel procura pelo nome
    }
    return c;
  };

  let ultima = "";
  let espera = null;

  const avisar = async () => {
    const conversa = await lerConversaCompleta();
    const chave = JSON.stringify(conversa);
    if (chave === ultima) return;
    ultima = chave;
    try {
      chrome.runtime.sendMessage({ tipo: "conversa", conversa });
    } catch (e) {
      // A extensão foi recarregada e este script ficou órfão: some em silêncio.
    }
  };

  const agendar = () => {
    clearTimeout(espera);
    espera = setTimeout(avisar, 400);
  };

  new MutationObserver(agendar).observe(document.body, {
    childList: true,
    subtree: true
  });

  chrome.runtime.onMessage.addListener((msg, _remetente, responder) => {
    if (msg && msg.tipo === "qualConversa") {
      lerConversaCompleta().then(responder, () => responder(lerConversa()));
      return true; // resposta assíncrona
    }
  });

  agendar();
})();
