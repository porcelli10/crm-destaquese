import jwt from "jsonwebtoken";
import api from "../services/api";

/*
 * O token da sessão tem UM lugar e UMA implementação: este arquivo.
 *
 * Antes ele morava em dois — o `useAuth` guardava e renovava, o `SocketContext`
 * lia e decidia se ainda servia — com as regras de vencimento escritas duas
 * vezes. Duas cópias divergem, e a divergência aparece do jeito mais caro:
 * quando uma acha que o token vale e a outra acha que não, a tela fica sem
 * tempo real sem nada dizendo por quê.
 */

/*
 * Autolimpeza do lixo de 2026-11-26: um bundle que foi ao ar sem o
 * REACT_APP_BACKEND_URL postava em URL relativa, o `serve -s` respondia 200
 * com o index.html, e o `guardarToken(data.token)` gravava a STRING
 * "undefined" no localStorage. Depois do conserto, o interceptor fazia
 * `JSON.parse("undefined")` e TODA requisição morria antes de sair — login
 * incluído, sem toast nenhum. Quem abriu o painel naquela janela ficou com a
 * chave envenenada; isto a remove no primeiro carregamento do bundle são.
 */
const VALOR_ENVENENADO = new Set(["undefined", "null", ""]);
["token", "companyId", "userId", "empresaVisitada"].forEach((chave) => {
  try {
    if (VALOR_ENVENENADO.has(localStorage.getItem(chave))) {
      localStorage.removeItem(chave);
    }
  } catch (e) {
    // localStorage indisponível (modo privado antigo): nada a limpar.
  }
});

/**
 * O token guardado, lido AGORA.
 *
 * Sempre relido, nunca preso numa closure: a renovação escreve no
 * `localStorage`, e quem tiver guardado o valor numa variável reapresenta o
 * vencido a cada reconexão, para sempre — foi exatamente o que aconteceu em
 * 2026-08-20, com 13 rejeições de "jwt expired" no mesmo minuto e a lista de
 * atendimentos congelada até o F5.
 */
export const lerTokenGuardado = () => {
  try {
    const token = JSON.parse(localStorage.getItem("token"));
    return typeof token === "string" && token ? token : null;
  } catch (e) {
    return null;
  }
};

/**
 * Guardar tem UM destino, e ele é o `localStorage`.
 *
 * Quem lê o token não é o axios: é o interceptor de REQUISIÇÃO do `useAuth`,
 * que monta o `Authorization` a partir do `localStorage` a cada chamada, e o
 * `SocketManager`, que lê de lá ao abrir a conexão. Gravar só em
 * `api.defaults.headers` não tem efeito nenhum — o interceptor sobrescreve o
 * cabeçalho com o valor guardado.
 */
export const guardarToken = (token) => {
  // Nunca gravar lixo: `JSON.stringify(undefined)` vira a STRING "undefined"
  // no setItem, e foi isso que envenenou o localStorage em 2026-11-26. Sem um
  // token de verdade, o guardado (que pode ainda ser válido) fica como está.
  if (typeof token !== "string" || !token) return;
  localStorage.setItem("token", JSON.stringify(token));
  api.defaults.headers.Authorization = `Bearer ${token}`;
};

const decodificar = (token) => {
  if (!token) return null;
  try {
    return jwt.decode(token) || null;
  } catch (e) {
    return null;
  }
};

/** Quando o token expira, em ms desde a época. 0 = não dá para saber. */
export const venceEm = (token) => {
  const { exp } = decodificar(token) ?? {};
  return exp ? exp * 1000 : 0;
};

/** Quando o token foi emitido, em ms desde a época. 0 = não dá para saber. */
const emitidoEm = (token) => {
  const { iat } = decodificar(token) ?? {};
  return iat ? iat * 1000 : 0;
};

/**
 * O token serve para abrir socket? A pergunta é **só se ele já venceu**, e a
 * margem é de segundos, não de minutos.
 *
 * Uma margem de 3 minutos aqui recarregava o painel a cada 15 (2026-08-20): a
 * primeira versão exigia `Date.now() < exp - 3min` e mandava recarregar quando
 * não fosse — com token de 15 minutos, isso é 20% do tempo. A margem faz
 * sentido para "vale a pena renovar antes de usar?" (é o `precisaRenovar`
 * abaixo), não para "abro a conexão ou desisto?".
 *
 * Os 5 segundos cobrem relógio de máquina levemente adiantado.
 *
 * **`exp` ausente NÃO conta como vencido.** Token que não diz quando vence é
 * decisão do servidor: mandamos e ele que recuse. Tratar como vencido põe o app
 * em laço por causa de um formato que não conhecemos.
 */
const TOLERANCIA_DE_RELOGIO = 5 * 1000;

export const tokenVencido = (token) => {
  if (!token) return true;
  const fim = venceEm(token);
  if (!fim) return false; // sem `exp`: quem decide é o servidor
  return Date.now() >= fim - TOLERANCIA_DE_RELOGIO;
};

export const tokenUtilizavel = (token) => Boolean(token) && !tokenVencido(token);

/**
 * Está na hora de renovar?
 *
 * A margem é **proporcional à vida do token**, e não um número fixo, porque a
 * validade é configurável no servidor (`JWT_EXPIRES_IN`). Com margem cravada,
 * subir o prazo do token no backend não daria folga nenhuma a mais aqui, e
 * baixá-lo faria a conta renovar tarde demais — o valor certo é sempre uma
 * fração do prazo que o próprio token declara.
 *
 * 25% da vida, com piso de 5 minutos. Num token de 8 h isso quer dizer renovar
 * quando faltarem 2 h: sobra tempo para a aba que o navegador congelou acordar
 * e renovar antes de o socket precisar reconectar.
 */
const MARGEM_MINIMA_MS = 5 * 60 * 1000;
const FATIA_DA_VIDA = 0.25;

export const precisaRenovar = (token) => {
  if (!token) return false; // sem token não há o que renovar
  const fim = venceEm(token);
  if (!fim) return false; // sem `exp`, quem decide é o servidor
  const inicio = emitidoEm(token);
  const vida = inicio && fim > inicio ? fim - inicio : 0;
  const margem = Math.max(MARGEM_MINIMA_MS, vida * FATIA_DA_VIDA);
  return Date.now() >= fim - margem;
};

/**
 * Pede um token novo ao servidor e o guarda.
 *
 * **Uma renovação por vez.** São vários gatilhos (o relógio, voltar para a aba,
 * a rede voltando, a reconexão do socket) e eles disparam juntos justamente no
 * pior momento — quando o notebook acorda, os quatro acontecem no mesmo
 * segundo. Sem a trava, cada um abriria um `POST /auth/refresh_token`, e cada
 * resposta reescreveria o `localStorage` com um token diferente enquanto o
 * socket lê de lá.
 *
 * **Nunca lança.** Quem chama está no meio de reconectar um socket ou de
 * atender um relógio; falhar em renovar não pode virar exceção solta. Devolve o
 * token novo, ou `null`. Sessão de fato morta continua sendo tratada pelo
 * interceptor de resposta do `useAuth`, que é quem decide o logout — aqui não
 * se decide isso.
 */
let renovacaoEmVoo = null;

/**
 * Visita de super-admin a outra empresa (somente leitura).
 *
 * Guardada no `localStorage`: `{ id, name, email, origem }`, onde `email` é o
 * login do cliente (mostrado na faixa) e `origem` é a empresa do próprio super. Durante a visita o token NÃO se renova — o
 * `/auth/refresh_token` devolveria o token da empresa de origem e a pessoa
 * sairia da visita sem perceber, com a faixa ainda dizendo o contrário.
 */
export const lerVisita = () => {
  try {
    return JSON.parse(localStorage.getItem("empresaVisitada")) || null;
  } catch (e) {
    return null;
  }
};

export const emVisita = () => Boolean(lerVisita());

/** Apaga a marca da visita e devolve o `companyId` guardado à empresa de origem. */
export const encerrarVisitaLocal = () => {
  const visita = lerVisita();
  localStorage.removeItem("empresaVisitada");
  if (visita?.origem) localStorage.setItem("companyId", visita.origem);
};

export const renovarToken = () => {
  if (emVisita()) return Promise.resolve(null);
  if (renovacaoEmVoo) return renovacaoEmVoo;

  renovacaoEmVoo = api
    .post("/auth/refresh_token")
    .then(({ data }) => {
      if (!data?.token) return null;
      guardarToken(data.token);
      return data.token;
    })
    .catch(() => null)
    .finally(() => {
      renovacaoEmVoo = null;
    });

  return renovacaoEmVoo;
};
