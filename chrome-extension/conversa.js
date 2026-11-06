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
  const JID = /(?:^|_)(\d{10,15})@c\.us(?:_|$)/;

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
      const span = cabecalho.querySelector("span[dir='auto'][title], span[title]") ||
        cabecalho.querySelector("span[dir='auto']");
      titulo = (span && (span.getAttribute("title") || span.textContent)) || "";
    }
    titulo = titulo.trim();

    let telefone = null;
    const comId = principal.querySelectorAll("[data-id]");
    for (let i = comId.length - 1; i >= 0 && !telefone; i--) {
      const m = JID.exec(comId[i].getAttribute("data-id") || "");
      if (m) telefone = m[1];
    }
    if (!telefone && pareceTelefone(titulo)) telefone = digitos(titulo);

    const grupo = !!principal.querySelector("[data-id*='@g.us']");

    if (!titulo && !telefone) return null;
    return { titulo, telefone, grupo };
  };

  let ultima = "";
  let espera = null;

  const avisar = () => {
    const conversa = lerConversa();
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
      responder(lerConversa());
    }
  });

  agendar();
})();
