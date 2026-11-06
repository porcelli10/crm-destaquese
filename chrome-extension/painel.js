/*
 * O painel lateral: login, a conversa aberta no WhatsApp Web e o que o CRM sabe
 * dela (2026-11-06).
 *
 * Leitura numa ida só (GET /extensao/conversa). Escrita SEMPRE pelas rotas que o
 * painel do CRM já usa — coluna, valor, etiqueta, ficha, nota, tarefa —, então a
 * extensão não tem regra própria e não diverge do CRM em nada que importe.
 *
 * Nada aqui toca no WhatsApp: o conversa.js só LÊ qual conversa está aberta.
 *
 * O DOM é montado com textContent (função `el`), nunca innerHTML com dado: o
 * nome do contato e a nota vêm de fora e entrariam como HTML.
 */

const SERVIDORES = {
  "https://api2.destaqueseagora.com.br": {
    nome: "atende.destaqueseagora.com.br",
    painel: "https://atende.destaqueseagora.com.br"
  },
  "https://apicrm.destaqueseagora.com.br": {
    nome: "crm-destaquese.destaqueseagora.com.br",
    painel: "https://crm-destaquese.destaqueseagora.com.br"
  }
};
const SERVIDOR_PADRAO = "https://api2.destaqueseagora.com.br";

const $conteudo = document.getElementById("conteudo");
const $usuario = document.getElementById("usuario");
const $sair = document.getElementById("sair");
const $aviso = document.getElementById("aviso");

let sessao = null; // { api, token, user }
let conversaAtual = null; // { titulo, telefone, grupo }
let dados = null; // resposta de /extensao/conversa
let colunas = null; // cache por funil: { [pipelineId]: [...] }
let etiquetasDaEmpresa = null;
let carregando = 0; // contador: só a ÚLTIMA leitura pinta a tela

// ---------------------------------------------------------------- utilidades

const el = (tag, props = {}, ...filhos) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === "class") n.className = v;
    else if (k === "text") n.textContent = v;
    else if (k.startsWith("on")) n.addEventListener(k.slice(2), v);
    else n.setAttribute(k, v === true ? "" : v);
  }
  for (const f of filhos.flat(Infinity)) {
    if (f === null || f === undefined || f === false) continue;
    n.append(f instanceof Node ? f : document.createTextNode(String(f)));
  }
  return n;
};

let avisoTimer = null;
const avisar = (texto, erro = false) => {
  $aviso.textContent = texto;
  $aviso.classList.toggle("erro-fundo", erro);
  $aviso.hidden = false;
  clearTimeout(avisoTimer);
  avisoTimer = setTimeout(() => ($aviso.hidden = true), erro ? 6000 : 2500);
};

const reais = n =>
  n === null || n === undefined
    ? "—"
    : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

// "1.500,50" / "1500.5" / "1500" → 1500.5. Vazio ou ilegível → NaN.
const lerValor = texto => {
  let t = String(texto || "").trim().replace(/[R$\s]/g, "");
  if (!t) return NaN;
  if (t.includes(",")) t = t.replace(/\./g, "").replace(",", ".");
  return Number(t);
};

const dataCurta = iso => {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit"
  });
};

const formatarTelefone = n => {
  const d = String(n || "").replace(/\D/g, "");
  const m = /^55(\d{2})(\d{4,5})(\d{4})$/.exec(d);
  return m ? `+55 (${m[1]}) ${m[2]}-${m[3]}` : d ? `+${d}` : "";
};

const statusLegivel = s =>
  ({ open: "Equipe", pending: "FixIA", closed: "Resolvido" }[s] || s || "");

// O exp do JWT, para renovar antes de vencer (o token vive 8 h).
const expiraEm = token => {
  try {
    const corpo = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")));
    return corpo.exp ? corpo.exp * 1000 : 0;
  } catch (e) {
    return 0;
  }
};

// ---------------------------------------------------------------- sessão e API

const guardarSessao = async s => {
  sessao = s;
  await chrome.storage.local.set({ sessao: s });
};

const limparSessao = async () => {
  sessao = null;
  dados = null;
  colunas = null;
  etiquetasDaEmpresa = null;
  await chrome.storage.local.remove("sessao");
};

// Renova pelo cookie de refresh, como o painel faz. Se o navegador não mandar o
// cookie (bloqueio de cookie de terceiros), cai no login — é o único efeito.
const renovar = async () => {
  if (!sessao) return false;
  try {
    const r = await fetch(`${sessao.api}/auth/refresh_token`, {
      method: "POST",
      credentials: "include"
    });
    if (!r.ok) return false;
    const corpo = await r.json();
    if (!corpo.token) return false;
    await guardarSessao({ ...sessao, token: corpo.token, user: corpo.user || sessao.user });
    return true;
  } catch (e) {
    return false;
  }
};

const api = async (metodo, caminho, corpo, tentouRenovar = false) => {
  if (!sessao) throw new Error("Entre com seu login do CRM");

  if (!tentouRenovar && expiraEm(sessao.token) - Date.now() < 10 * 60 * 1000) {
    await renovar();
  }

  let r;
  try {
    r = await fetch(`${sessao.api}${caminho}`, {
      method: metodo,
      credentials: "include",
      headers: {
        Authorization: `Bearer ${sessao.token}`,
        ...(corpo !== undefined ? { "Content-Type": "application/json" } : {})
      },
      body: corpo !== undefined ? JSON.stringify(corpo) : undefined
    });
  } catch (e) {
    throw new Error("Sem conexão com o CRM. Confira a internet.");
  }

  // O backend usa 403 também para token inválido: tenta renovar uma vez.
  if ((r.status === 401 || r.status === 403) && !tentouRenovar) {
    const corpoErro = await r.clone().json().catch(() => ({}));
    const ehToken = r.status === 401 || /token|session/i.test(String(corpoErro.error || ""));
    if (ehToken) {
      if (await renovar()) return api(metodo, caminho, corpo, true);
      await limparSessao();
      desenharLogin("Sua sessão expirou. Entre de novo.");
      throw new Error("Sessão expirada");
    }
  }

  const texto = await r.text();
  let json = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch (e) {
    json = null;
  }

  if (!r.ok) {
    const msg = (json && (json.error || json.message)) || `Erro ${r.status}`;
    throw new Error(traduzirErro(msg));
  }
  return json;
};

const traduzirErro = msg =>
  ({
    ERR_NO_PERMISSION: "Você não tem permissão para isto.",
    ERR_INVALID_CREDENTIALS: "E-mail ou senha inválidos.",
    ERR_SESSION_EXPIRED: "Sessão expirada. Entre de novo."
  }[msg] || msg);

// ---------------------------------------------------------------- login

const desenharLogin = (mensagem = "") => {
  $usuario.textContent = "";
  $sair.hidden = true;
  $conteudo.replaceChildren();

  const email = el("input", { type: "email", autocomplete: "username", required: true });
  const senha = el("input", { type: "password", autocomplete: "current-password", required: true });
  const servidor = el(
    "select",
    {},
    Object.entries(SERVIDORES).map(([url, s]) =>
      el("option", { value: url, text: s.nome })
    )
  );
  const erro = el("p", { class: "erro", text: mensagem });
  const botao = el("button", { class: "principal", type: "submit", text: "Entrar" });

  chrome.storage.local.get("ultimoServidor").then(({ ultimoServidor }) => {
    servidor.value = ultimoServidor || SERVIDOR_PADRAO;
  });

  const form = el(
    "form",
    {
      class: "cartao",
      onsubmit: async e => {
        e.preventDefault();
        erro.textContent = "";
        botao.disabled = true;
        try {
          const r = await fetch(`${servidor.value}/auth/login`, {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ email: email.value.trim(), password: senha.value })
          });
          const corpo = await r.json().catch(() => ({}));
          if (!r.ok || !corpo.token) {
            throw new Error(traduzirErro(corpo.error || `Erro ${r.status}`));
          }
          await chrome.storage.local.set({ ultimoServidor: servidor.value });
          await guardarSessao({ api: servidor.value, token: corpo.token, user: corpo.user });
          iniciar();
        } catch (err) {
          erro.textContent = err.message || "Não foi possível entrar.";
        } finally {
          botao.disabled = false;
        }
      }
    },
    el("h2", { text: "Entrar no CRM" }),
    el("p", { class: "fraco", text: "Use o mesmo login do painel. O que você gravar aqui sai no seu nome." }),
    el("label", { text: "E-mail" }),
    email,
    el("label", { text: "Senha" }),
    senha,
    el("label", { text: "Endereço do CRM" }),
    servidor,
    el("div", { class: "linha" }, botao),
    erro
  );

  $conteudo.append(form);
  email.focus();
};

$sair.addEventListener("click", async () => {
  try {
    await api("DELETE", "/auth/logout");
  } catch (e) {
    // sair localmente de qualquer jeito
  }
  await limparSessao();
  desenharLogin();
});

// ---------------------------------------------------------------- a conversa aberta

const abaDoWhatsapp = async () => {
  const [aba] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (aba && String(aba.url || "").startsWith("https://web.whatsapp.com/")) return aba;
  return null;
};

// Por que não há conversa: a tela diz isso em vez de um "abra uma conversa"
// genérico, que já fez parecer defeito.
let motivoSemConversa = "";

const perguntarAba = async abaId => {
  try {
    return { ok: true, conversa: await chrome.tabs.sendMessage(abaId, { tipo: "qualConversa" }) };
  } catch (e) {
    return { ok: false };
  }
};

const lerConversaDaAba = async () => {
  const aba = await abaDoWhatsapp();
  if (!aba) {
    motivoSemConversa = "fora";
    return null;
  }

  let resposta = await perguntarAba(aba.id);

  // A aba foi aberta ANTES de a extensão ser instalada (ou recarregada): o
  // Chrome não põe o content script nela sozinho. Injeta agora.
  if (!resposta.ok) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: aba.id }, files: ["conversa.js"] });
      resposta = await perguntarAba(aba.id);
    } catch (e) {
      // sem permissão ou página ainda carregando
    }
  }

  if (!resposta.ok) {
    motivoSemConversa = "sem_script";
    const chave = `conversa:${aba.id}`;
    const guardado = await chrome.storage.session.get(chave);
    return guardado[chave] || null;
  }

  motivoSemConversa = resposta.conversa ? "" : "nenhuma";
  return resposta.conversa || null;
};

const chaveDaEscolha = titulo =>
  `escolha:${sessao.api}:${sessao.user && sessao.user.companyId}:${titulo}`;

const mesmaConversa = (a, b) =>
  !!a && !!b && a.titulo === b.titulo && a.telefone === b.telefone && a.grupo === b.grupo;
// (o lid não entra: muda entre mensagens da mesma conversa)

const atualizarConversa = async (forcar = false) => {
  if (!sessao) return;
  const conversa = await lerConversaDaAba();
  if (!forcar && mesmaConversa(conversa, conversaAtual)) return;
  conversaAtual = conversa;
  await carregar();
};

const carregar = async () => {
  const minha = ++carregando;
  const c = conversaAtual;

  if (!c) {
    dados = null;
    desenharSemConversa();
    return;
  }
  if (c.grupo) {
    dados = null;
    desenharMensagem("Isto é um grupo", "Grupos não ficam no CRM: a Cloud API não fala com grupo.");
    return;
  }

  desenharCarregando(c);

  let query = "";
  if (c.telefone) {
    query = `telefone=${encodeURIComponent(c.telefone)}`;
  } else if (c.titulo) {
    const chave = chaveDaEscolha(c.titulo);
    const salvo = (await chrome.storage.local.get(chave))[chave];
    if (salvo) query = `contactId=${encodeURIComponent(salvo)}`;
  }

  // Sem número: procura o cliente no CRM pelo nome da conversa. Um único
  // contato com exatamente esse nome abre sozinho; mais de um (ou nenhum) cai
  // na busca, já preenchida.
  if (!query && c.titulo) {
    try {
      const r = await api("GET", `/contacts?searchParam=${encodeURIComponent(c.titulo)}&pageNumber=1`);
      if (minha !== carregando) return;
      const alvo = c.titulo.trim().toLowerCase();
      const iguais = ((r && r.contacts) || []).filter(
        ct => String(ct.name || "").trim().toLowerCase() === alvo && !ct.isGroup
      );
      if (iguais.length === 1) query = `contactId=${iguais[0].id}`;
    } catch (e) {
      // segue para a busca manual
    }
  }

  if (!query) {
    if (minha === carregando) desenharBusca(c, null);
    return;
  }

  try {
    const r = await api("GET", `/extensao/conversa?${query}`);
    if (minha !== carregando) return;
    dados = r;
    if (r.encontrado) desenharContato();
    else desenharBusca(c, r.telefone);
  } catch (e) {
    if (minha !== carregando || !sessao) return;
    desenharMensagem("Não deu para carregar", e.message);
  }
};

// ---------------------------------------------------------------- telas simples

const desenharMensagem = (titulo, texto) => {
  $conteudo.replaceChildren(
    el(
      "div",
      { class: "cartao vazio" },
      el("strong", { text: titulo }),
      el("p", { text: texto }),
      el("button", { onclick: () => atualizarConversa(true), text: "Tentar de novo" })
    )
  );
};

const desenharSemConversa = () => {
  if (motivoSemConversa === "fora") {
    desenharMensagem(
      "Abra o WhatsApp Web nesta janela",
      "O painel acompanha a aba do WhatsApp Web (web.whatsapp.com) que estiver selecionada."
    );
  } else if (motivoSemConversa === "sem_script") {
    desenharMensagem(
      "Não consegui ler o WhatsApp Web",
      "Recarregue a aba do WhatsApp (F5) e clique em Tentar de novo."
    );
  } else {
    desenharMensagem(
      "Abra uma conversa no WhatsApp Web",
      "Clique numa conversa na lista da esquerda. Se ela já estiver aberta, o WhatsApp pode ter mudado a página: use Tentar de novo ou recarregue a aba."
    );
  }
};

const desenharCarregando = c => {
  $conteudo.replaceChildren(
    el(
      "div",
      { class: "cartao vazio" },
      el("strong", { text: c.titulo || formatarTelefone(c.telefone) }),
      el("p", { class: "fraco", text: "Carregando…" })
    )
  );
};

// Contato não encontrado pelo telefone (ou conversa sem telefone, como @lid):
// a pessoa procura o cliente no CRM, e a escolha fica lembrada para o título.
const desenharBusca = (c, telefone) => {
  const campo = el("input", {
    type: "search",
    placeholder: "Nome ou número do cliente (3 letras)",
    value: c.titulo && !telefone ? c.titulo : ""
  });
  const resultados = el("div");
  let espera = null;

  const buscar = () => {
    clearTimeout(espera);
    const termo = campo.value.trim();
    if (termo.length < 3) {
      resultados.replaceChildren();
      return;
    }
    espera = setTimeout(async () => {
      try {
        const r = await api("GET", `/contacts?searchParam=${encodeURIComponent(termo)}&pageNumber=1`);
        const lista = (r && r.contacts) || [];
        resultados.replaceChildren(
          ...(lista.length
            ? lista.slice(0, 10).map(ct =>
                el(
                  "button",
                  {
                    class: "resultado",
                    onclick: async () => {
                      if (c.titulo) await chrome.storage.local.set({ [chaveDaEscolha(c.titulo)]: ct.id });
                      conversaAtual = { ...c, telefone: null };
                      try {
                        const r2 = await api("GET", `/extensao/conversa?contactId=${ct.id}`);
                        dados = r2;
                        if (r2.encontrado) desenharContato();
                      } catch (e) {
                        avisar(e.message, true);
                      }
                    }
                  },
                  el("strong", { text: ct.name || formatarTelefone(ct.number) }),
                  el("div", { class: "meta", text: formatarTelefone(ct.number) })
                )
              )
            : [el("p", { class: "fraco", text: "Nenhum contato encontrado." })])
        );
      } catch (e) {
        resultados.replaceChildren(el("p", { class: "erro", text: e.message }));
      }
    }, 400);
  };
  campo.addEventListener("input", buscar);

  $conteudo.replaceChildren(
    el(
      "div",
      { class: "cartao" },
      el("h2", { text: "Cliente não encontrado" }),
      el("p", { class: "nome", text: c.titulo || formatarTelefone(telefone) }),
      telefone
        ? el("p", { class: "fraco", text: `Nenhum contato com ${formatarTelefone(telefone)} no CRM.` })
        : el("p", {
            class: "fraco",
            text: "O WhatsApp não mostrou o número desta conversa. Procure o cliente no CRM:"
          }),
      el("label", { text: "Procurar cliente" }),
      campo,
      resultados
    )
  );
  if (campo.value) buscar();
};

// ---------------------------------------------------------------- o cliente

const recarregarDados = async () => {
  if (!dados || !dados.contato) return;
  try {
    const r = await api("GET", `/extensao/conversa?contactId=${dados.contato.id}`);
    dados = r;
    if (r.encontrado) desenharContato();
  } catch (e) {
    avisar(e.message, true);
  }
};

const executar = async (botao, acao, sucesso) => {
  if (botao) botao.disabled = true;
  try {
    await acao();
    if (sucesso) avisar(sucesso);
    await recarregarDados();
  } catch (e) {
    avisar(e.message, true);
  } finally {
    if (botao) botao.disabled = false;
  }
};

const carregarColunas = async pipelineId => {
  colunas = colunas || {};
  const chave = pipelineId || "padrao";
  if (!colunas[chave]) {
    const r = await api("GET", `/tags/kanban${pipelineId ? `?pipelineId=${pipelineId}` : ""}`);
    colunas[chave] = (r && r.lista) || [];
  }
  return colunas[chave];
};

const carregarEtiquetas = async () => {
  if (!etiquetasDaEmpresa) {
    const r = await api("GET", "/tags/list");
    etiquetasDaEmpresa = (r || []).filter(t => Number(t.kanban) !== 1);
  }
  return etiquetasDaEmpresa;
};

const desenharContato = () => {
  const { contato, atendimento } = dados;
  const servidor = SERVIDORES[sessao.api] || SERVIDORES[SERVIDOR_PADRAO];

  const cabeca = el(
    "section",
    { class: "cartao" },
    el("p", { class: "nome", text: contato.name || formatarTelefone(contato.number) }),
    el("div", { class: "meta", text: formatarTelefone(contato.number) }),
    atendimento
      ? el(
          "div",
          { class: "linha" },
          el("span", { class: "status", text: statusLegivel(atendimento.status) }),
          el("span", { class: "fraco", text: atendimento.dono ? `com ${atendimento.dono}` : "sem atendente" }),
          el("a", {
            href: `${servidor.painel}/tickets/${atendimento.uuid}`,
            target: "_blank",
            rel: "noopener",
            text: "Abrir no CRM"
          })
        )
      : el("p", { class: "fraco", text: "Sem atendimento no CRM ainda." })
  );

  $conteudo.replaceChildren(
    cabeca,
    atendimento ? secaoFunil() : null,
    atendimento ? secaoEtiquetas() : null,
    secaoFicha(),
    secaoNotas(),
    secaoTarefas(),
    dados.os ? secaoOs() : null
  );
};

const secaoFunil = () => {
  const { atendimento } = dados;
  const seletor = el("select", { "aria-label": "Coluna do funil" }, el("option", { value: "", text: "Carregando…" }));
  const salvarColuna = el("button", { text: "Mover" });
  const valor = el("input", {
    inputmode: "decimal",
    placeholder: "0,00",
    "aria-label": "Valor do negócio"
  });
  const fechada = el("input", { type: "checkbox", id: "vendaFechada" });
  const salvarValor = el("button", { text: "Lançar" });

  carregarColunas(atendimento.pipelineId)
    .then(lista => {
      seletor.replaceChildren(
        el("option", { value: "", text: "Em aberto (sem coluna)" }),
        ...lista.map(t => el("option", { value: String(t.id), text: t.name }))
      );
      seletor.value = atendimento.coluna ? String(atendimento.coluna.id) : "";
    })
    .catch(e => avisar(e.message, true));

  salvarColuna.addEventListener("click", () =>
    executar(
      salvarColuna,
      () =>
        api("PUT", `/kanban/tickets/${atendimento.id}/column`, {
          tagId: seletor.value ? Number(seletor.value) : null
        }),
      "Card movido."
    )
  );

  salvarValor.addEventListener("click", () => {
    const v = lerValor(valor.value);
    if (!Number.isFinite(v) || v < 0) {
      avisar("Informe um valor válido, como 1.500,00", true);
      return;
    }
    const temValor = atendimento.value !== null && atendimento.value > 0;
    executar(
      salvarValor,
      () =>
        api("PUT", `/kanban/tickets/${atendimento.id}/value`, {
          value: v,
          moverParaFechamento: fechada.checked,
          // Num card que já tem valor, lançar é uma NOVA venda (soma ao total),
          // como o padrão do CRM. Corrigir o valor fica no painel.
          novaVenda: temValor
        }),
      temValor ? "Nova venda lançada." : "Valor lançado."
    ).then(() => (valor.value = ""));
  });

  return el(
    "section",
    { class: "cartao" },
    el("h2", { text: "Funil" }),
    el("div", { class: "linha" }, seletor, salvarColuna),
    el("label", {
      text:
        atendimento.value > 0
          ? `Valor: ${reais(atendimento.value)} — lançar outra venda`
          : "Valor do negócio"
    }),
    el("div", { class: "linha" }, valor, salvarValor),
    el(
      "label",
      { for: "vendaFechada", class: "caixa" },
      fechada,
      " Venda fechada (move para a coluna de fechamento)"
    )
  );
};

const secaoEtiquetas = () => {
  const { atendimento } = dados;
  const seletor = el("select", { "aria-label": "Adicionar etiqueta" }, el("option", { value: "", text: "Adicionar etiqueta…" }));

  carregarEtiquetas()
    .then(lista => {
      const ja = new Set(atendimento.etiquetas.map(t => t.id));
      seletor.append(
        ...lista.filter(t => !ja.has(t.id)).map(t => el("option", { value: String(t.id), text: t.name }))
      );
    })
    .catch(e => avisar(e.message, true));

  seletor.addEventListener("change", () => {
    if (!seletor.value) return;
    const id = seletor.value;
    executar(seletor, () => api("PUT", `/ticket-tags/${atendimento.id}/${id}`), "Etiqueta adicionada.");
  });

  return el(
    "section",
    { class: "cartao" },
    el("h2", { text: "Etiquetas" }),
    atendimento.etiquetas.length
      ? el(
          "div",
          { class: "chips" },
          atendimento.etiquetas.map(t =>
            el(
              "span",
              { class: "chip", style: `border-color:${t.color || "var(--borda)"}` },
              t.name,
              el("button", {
                "aria-label": `Tirar a etiqueta ${t.name}`,
                title: "Tirar",
                text: "×",
                onclick: e =>
                  executar(
                    e.currentTarget,
                    () => api("DELETE", `/ticket-tags/${atendimento.id}/${t.id}`),
                    "Etiqueta removida."
                  )
              })
            )
          )
        )
      : el("p", { class: "fraco", text: "Nenhuma etiqueta." }),
    el("div", { class: "linha" }, seletor)
  );
};

const secaoFicha = () => {
  const { ficha, contato } = dados;
  const campos = (ficha && ficha.campos) || [];
  if (!campos.length) {
    return el(
      "section",
      { class: "cartao" },
      el("h2", { text: "Ficha do cliente" }),
      el("p", { class: "fraco", text: "A empresa ainda não tem campos de ficha." })
    );
  }

  const entradas = campos.map(c => {
    const input = el(c.name.length > 0 && /observa/i.test(c.name) ? "textarea" : "input", {});
    input.value = c.value || "";
    return { campo: c, input };
  });
  const salvar = el("button", { class: "principal", text: "Salvar ficha" });

  salvar.addEventListener("click", () => {
    // Só o que MUDOU: salvar fixa o campo, e mandar todos congelaria o que o
    // agente preencheu sem ninguém ter mexido.
    const mudou = entradas
      .filter(({ campo, input }) => (campo.value || "") !== input.value.trim())
      .map(({ campo, input }) => ({ name: campo.name, value: input.value.trim() }));
    if (!mudou.length) {
      avisar("Nada mudou na ficha.");
      return;
    }
    executar(
      salvar,
      () => api("PUT", `/contacts/${contato.id}/agent-fields`, { campos: mudou }),
      "Ficha salva."
    );
  });

  return el(
    "section",
    { class: "cartao" },
    el("h2", { text: "Ficha do cliente" }),
    entradas.map(({ campo, input }) => [
      el("label", { text: campo.name }),
      input,
      campo.pinned
        ? el("div", {
            class: "fixado",
            text: `Fixado${campo.pinnedByName ? ` por ${campo.pinnedByName}` : ""} — o agente não altera`
          })
        : null
    ]),
    el("div", { class: "linha" }, salvar)
  );
};

const secaoNotas = () => {
  const { notas, atendimento } = dados;
  const texto = el("textarea", { placeholder: "Ex.: liguei 14h, caixa postal", "aria-label": "Nova nota" });
  const salvar = el("button", { class: "principal", text: "Salvar nota" });

  salvar.addEventListener("click", () => {
    const nota = texto.value.trim();
    if (!nota) return;
    executar(
      salvar,
      () => api("POST", "/ticket-notes", { note: nota, ticketId: atendimento.id }),
      "Nota salva."
    );
  });

  return el(
    "section",
    { class: "cartao" },
    el("h2", { text: "Notas" }),
    notas.length
      ? notas.map(n =>
          el(
            "div",
            { class: "item" },
            el("div", { text: n.note }),
            el("div", { class: "meta", text: `${n.autor || "—"} · ${dataCurta(n.createdAt)}` })
          )
        )
      : el("p", { class: "fraco", text: "Nenhuma nota." }),
    atendimento
      ? [texto, el("div", { class: "linha" }, salvar)]
      : el("p", { class: "fraco", text: "A nota precisa de um atendimento no CRM." })
  );
};

const secaoTarefas = () => {
  const { tarefas, contato, atendimento } = dados;
  const titulo = el("input", { placeholder: "Ex.: ligar para confirmar", "aria-label": "Nova tarefa" });
  const prazo = el("input", { type: "datetime-local", "aria-label": "Prazo" });
  const salvar = el("button", { class: "principal", text: "Criar tarefa" });

  salvar.addEventListener("click", () => {
    if (!titulo.value.trim()) {
      avisar("Escreva o que é a tarefa.", true);
      return;
    }
    const corpo = {
      title: titulo.value.trim(),
      contactId: contato.id,
      ticketId: atendimento ? atendimento.id : undefined,
      userId: sessao.user && sessao.user.id
    };
    if (prazo.value) {
      const d = new Date(prazo.value); // datetime-local é hora local
      if (Number.isNaN(d.getTime())) {
        avisar("Prazo inválido.", true);
        return;
      }
      corpo.dueAt = d.toISOString();
      corpo.remindMinutesBefore = 15;
    }
    executar(salvar, () => api("POST", "/tasks", corpo), "Tarefa criada.");
  });

  return el(
    "section",
    { class: "cartao" },
    el("h2", { text: "Tarefas pendentes" }),
    tarefas.length
      ? tarefas.map(t => {
          const vencida = t.dueAt && new Date(t.dueAt).getTime() < Date.now();
          return el(
            "div",
            { class: "item linha-item" },
            el(
              "div",
              { class: "crescer" },
              el("div", { text: t.title }),
              t.dueAt
                ? el("div", { class: vencida ? "meta erro" : "meta", text: `${vencida ? "Vencida · " : ""}${dataCurta(t.dueAt)}` })
                : null
            ),
            el("button", {
              class: "link",
              text: "Concluir",
              onclick: e =>
                executar(e.currentTarget, () => api("PUT", `/tasks/${t.id}`, { status: "concluida" }), "Tarefa concluída.")
            })
          );
        })
      : el("p", { class: "fraco", text: "Nenhuma tarefa pendente." }),
    el("label", { text: "Nova tarefa" }),
    titulo,
    el("label", { text: "Prazo (opcional)" }),
    prazo,
    el("div", { class: "linha" }, salvar)
  );
};

const STATUS_DA_OS = {
  aberto: "Aberto",
  avaliacao: "Em avaliação",
  orcamento: "Orçamento enviado",
  aprovado: "Aprovado",
  reprovado: "Reprovado",
  concluido: "Concluído",
  garantia: "Em garantia"
};

const secaoOs = () => {
  const os = dados.os;
  const servidor = SERVIDORES[sessao.api] || SERVIDORES[SERVIDOR_PADRAO];
  const aparelho = [os.equipmentType, os.brand, os.model].filter(Boolean).join(" · ");
  return el(
    "section",
    { class: "cartao" },
    el("h2", { text: "Ordem de serviço" }),
    el(
      "div",
      { class: "linha" },
      el("strong", { text: `O.S. ${String(os.number).padStart(4, "0")}` }),
      el("span", { class: "status", text: STATUS_DA_OS[os.status] || os.status })
    ),
    aparelho ? el("div", { class: "meta", text: aparelho }) : null,
    os.totalValue !== null && os.totalValue !== undefined
      ? el("div", { text: reais(os.totalValue) })
      : null,
    os.emAndamento > 1
      ? el("div", { class: "meta", text: `+${os.emAndamento - 1} em andamento` })
      : null,
    el(
      "div",
      { class: "linha" },
      el("a", {
        href: `${servidor.painel}/service-orders?os=${os.id}`,
        target: "_blank",
        rel: "noopener",
        text: "Abrir a O.S."
      })
    )
  );
};

// ---------------------------------------------------------------- início

const iniciar = async () => {
  const { sessao: guardada } = await chrome.storage.local.get("sessao");
  if (!guardada || !guardada.token) {
    desenharLogin();
    return;
  }
  sessao = guardada;
  $usuario.textContent = (sessao.user && sessao.user.name) || "";
  $sair.hidden = false;
  conversaAtual = null;
  await atualizarConversa(true);
};

// A conversa trocou na aba (o background guarda o que o conversa.js avisa).
chrome.storage.onChanged.addListener((mudancas, area) => {
  if (area !== "session" || !sessao) return;
  if (Object.keys(mudancas).some(k => k.startsWith("conversa:"))) atualizarConversa();
});

// Trocou de aba ou a aba navegou.
chrome.tabs.onActivated.addListener(() => sessao && atualizarConversa());
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (sessao && info.status === "complete") atualizarConversa();
});

// Voltar ao painel depois de um tempo relê o cliente (alguém pode ter mexido
// pelo CRM).
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && sessao) atualizarConversa(true);
});

iniciar();
