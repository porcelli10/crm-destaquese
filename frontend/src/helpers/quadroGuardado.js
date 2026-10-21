/*
 * O último quadro do Kanban guardado no NAVEGADOR (IndexedDB), para a primeira
 * abertura depois de um F5 ou de um login aparecer na hora (2026-10-21).
 *
 * O cache em memória do `pages/Kanban` (`ultimoQuadro`) já servia a volta à
 * tela, mas morre no F5; aí o quadro da IBTECH esperava ~1 s de servidor e
 * rede. Com isto a tela pinta o que se viu da última vez e a resposta do
 * servidor troca por cima.
 *
 * - **A chave é a mesma do cache em memória** (empresa + usuário + funil +
 *   período): o quadro de um atendente nunca aparece para outro.
 * - **Apagado no logout** (`apagarQuadrosGuardados`): são nomes, telefones e
 *   prévias de conversa, e o computador da loja é compartilhado.
 * - **Validade de 7 dias** e no máximo 6 quadros; o mais velho sai.
 * - Tudo é best-effort: navegador sem IndexedDB, aba anônima ou erro de
 *   gravação só fazem o quadro voltar a esperar o servidor, como antes.
 */
const BANCO = "crm-cache";
const LOJA = "quadros";
const VALIDADE_MS = 7 * 24 * 3600 * 1000;
const MAX_QUADROS = 6;

const abrir = () =>
  new Promise((ok, falha) => {
    if (typeof indexedDB === "undefined") return falha(new Error("sem idb"));
    const pedido = indexedDB.open(BANCO, 1);
    pedido.onupgradeneeded = () => {
      const db = pedido.result;
      if (!db.objectStoreNames.contains(LOJA)) db.createObjectStore(LOJA);
    };
    pedido.onsuccess = () => ok(pedido.result);
    pedido.onerror = () => falha(pedido.error);
  });

const operar = async (modo, fazer) => {
  const db = await abrir();
  try {
    return await new Promise((ok, falha) => {
      const tx = db.transaction(LOJA, modo);
      const loja = tx.objectStore(LOJA);
      let resultado;
      Promise.resolve(fazer(loja)).then((r) => {
        resultado = r;
      });
      tx.oncomplete = () => ok(resultado);
      tx.onerror = () => falha(tx.error);
      tx.onabort = () => falha(tx.error);
    });
  } finally {
    db.close();
  }
};

const pedido = (req) =>
  new Promise((ok, falha) => {
    req.onsuccess = () => ok(req.result);
    req.onerror = () => falha(req.error);
  });

/** O quadro guardado para esta chave, ou null. Nunca lança. */
export const lerQuadroGuardado = async (chave) => {
  if (!chave) return null;
  try {
    const db = await abrir();
    try {
      const tx = db.transaction(LOJA, "readonly");
      const valor = await pedido(tx.objectStore(LOJA).get(chave));
      if (!valor || Date.now() - (valor.em || 0) > VALIDADE_MS) return null;
      return valor;
    } finally {
      db.close();
    }
  } catch (e) {
    return null;
  }
};

/*
 * Grava sem bloquear quem chamou. Escrita pedida de novo antes de a anterior
 * sair substitui o pedido: num dia de movimento o quadro muda a cada poucos
 * segundos, e gravar 1 MB a cada card seria trabalho jogado fora.
 */
let pendente = null;
let agendado = null;

export const guardarQuadro = (chave, dados) => {
  if (!chave) return;
  pendente = { chave, ...dados, em: Date.now() };
  if (agendado) return;
  agendado = setTimeout(async () => {
    const valor = pendente;
    pendente = null;
    agendado = null;
    try {
      await operar("readwrite", async (loja) => {
        loja.put(valor, valor.chave);
        const todos = await pedido(loja.getAll());
        if (todos.length > MAX_QUADROS) {
          todos
            .sort((a, b) => (a.em || 0) - (b.em || 0))
            .slice(0, todos.length - MAX_QUADROS)
            .forEach((q) => loja.delete(q.chave));
        }
      });
    } catch (e) {
      // best-effort
    }
  }, 2000);
};

/** Apaga todos os quadros guardados (logout). Nunca lança. */
export const apagarQuadrosGuardados = async () => {
  if (agendado) {
    clearTimeout(agendado);
    agendado = null;
    pendente = null;
  }
  try {
    await operar("readwrite", (loja) => loja.clear());
  } catch (e) {
    // best-effort
  }
};
