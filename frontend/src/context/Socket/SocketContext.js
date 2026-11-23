import { createContext } from "react";
import openSocket from "socket.io-client";
import recarregarUmaVez from "../../helpers/recarregarUmaVez";
import {
  lerTokenGuardado,
  renovarToken,
  tokenUtilizavel
} from "../../helpers/tokenDaSessao";

/** Teto do atraso aleatório da recarga depois de reconectar — ver `onReconnect`. */
const ATRASO_MAXIMO_DA_RECARGA_MS = 15000;

class ManagedSocket {
  constructor(socketManager) {
    this.socketManager = socketManager;
    this.rawSocket = socketManager.currentSocket;
    this.callbacks = [];
    this.joins = [];
    this.reconexoes = [];

    // Guardado para o `disconnect` tirar: cada tela que abre um ManagedSocket
    // pendurava este ouvinte no socket compartilhado para sempre, e num dia
    // de uso eram milhares, todos refazendo joins a cada reconexão.
    this.aoConectar = () => {
      if (!this.rawSocket.recovered) {
        const refreshJoinsOnReady = () => {
          for (const j of this.joins) {
            console.debug("refreshing join", j);
            this.rawSocket.emit(`join${j.event}`, ...j.params);
          }
          this.rawSocket.off("ready", refreshJoinsOnReady);
        };
        for (const j of this.callbacks) {
          this.rawSocket.off(j.event, j.callback);
          this.rawSocket.on(j.event, j.callback);
        }
        
        this.rawSocket.on("ready", refreshJoinsOnReady);
      }
    };
    this.rawSocket.on("connect", this.aoConectar);
  }
  
  on(event, callback) {
    if (event === "ready" || event === "connect") {
      return this.socketManager.onReady(callback);
    }
    this.callbacks.push({event, callback});
    return this.rawSocket.on(event, callback);
  }
  
  off(event, callback) {
    const i = this.callbacks.findIndex((c) => c.event === event && c.callback === callback);
    this.callbacks.splice(i, 1);
    return this.rawSocket.off(event, callback);
  }
  
  emit(event, ...params) {
    if (event.startsWith("join")) {
      this.joins.push({ event: event.substring(4), params });
      console.log("Joining", { event: event.substring(4), params});
    }
    return this.rawSocket.emit(event, ...params);
  }
  
  /**
   * Avisa quando o socket VOLTA depois de ter caído (notebook que dormiu, rede
   * que oscilou, deploy do servidor). A primeira conexão não conta.
   *
   * A reconexão só refazia os `join`: o que chegou durante a queda não é
   * reenviado por ninguém, e a tela ficava com buracos — mensagem que nunca
   * aparece, atendimento que não sobe — até um F5. Quem usa isto recarrega o
   * que mostra.
   */
  onReconnect(callback) {
    let jaConectou = this.rawSocket.connected;
    const aoConectar = () => {
      if (!jaConectou) {
        jaConectou = true;
        return;
      }
      /*
       * A recarga espera um tempo ALEATÓRIO (até 15s), e isso não é enfeite
       * (23/11/2026). Depois de um deploy, todas as abas abertas do sistema
       * reconectam no mesmo segundo e pediam listas, conversa e o quadro do
       * Kanban inteiro juntas: ~55 navegadores travaram o backend por 21s, o
       * /health não respondeu e o Swarm derrubou o container novo — duas vezes
       * seguidas, com o sistema fora do ar. Espalhadas, as recargas cabem.
       */
      setTimeout(callback, Math.floor(Math.random() * ATRASO_MAXIMO_DA_RECARGA_MS));
    };
    this.reconexoes.push(aoConectar);
    this.rawSocket.on("connect", aoConectar);
  }

  disconnect() {
    this.rawSocket.off("connect", this.aoConectar);
    for (const r of this.reconexoes) {
      this.rawSocket.off("connect", r);
    }
    this.reconexoes = [];
    for (const j of this.joins) {
      this.rawSocket.emit(`leave${j.event}`, ...j.params);
    }
    this.joins = [];
    for (const c of this.callbacks) {
      this.rawSocket.off(c.event, c.callback);
    }
    this.callbacks = [];
  }
}

class DummySocket {
  onReconnect(..._) {}
  on(..._) {}
  off(..._) {}
  emit(..._) {}
  disconnect() {}
}

const SocketManager = {
  currentCompanyId: -1,
  currentUserId: -1,
  currentSocket: null,
  socketReady: false,

  /**
   * Recarrega a página UMA vez. A regra e as duas travas moram em
   * `helpers/recarregarUmaVez` — o error boundary precisa da MESMA janela por
   * outro motivo (arquivo de tela que sumiu num deploy), e duas travas
   * separadas se ignorariam, produzindo o laço que cada uma sozinha evita.
   */
  recarregarUmaVez: function(motivo) {
    recarregarUmaVez(motivo);
  },

  getSocket: function(companyId) {
    let userId = null;
    if (localStorage.getItem("userId")) {
      userId = localStorage.getItem("userId");
    }

    if (!companyId && !this.currentSocket) {
      return new DummySocket();
    }

    if (companyId && typeof companyId !== "string") {
      companyId = `${companyId}`;
    }

    if (companyId !== this.currentCompanyId || userId !== this.currentUserId) {
      if (this.currentSocket) {
        console.warn("closing old socket - company or user changed");
        this.currentSocket.removeAllListeners();
        this.currentSocket.disconnect();
        this.currentSocket = null;

        /*
         * O par (empresa, usuário) cai JUNTO com o socket.
         *
         * Abaixo há saídas antecipadas — sem token, token vencido — que
         * acontecem DEPOIS desta linha e ANTES de `currentCompanyId` receber o
         * valor novo. Sem zerar aqui, ele seguia apontando para a sessão que
         * acabou de ser fechada: quem saía e entrava de novo com o MESMO
         * usuário caía no `if` acima como "nada mudou", pulava a reabertura e
         * chegava ao fim da função com `currentSocket` nulo — o
         * `Cannot read properties of null (reading 'on')` do construtor do
         * ManagedSocket, estourando na tela de login.
         */
        this.currentCompanyId = -1;
        this.currentUserId = -1;
      }

      let token = lerTokenGuardado();

      if (!token) {
        return new DummySocket();
      }

      if (!tokenUtilizavel(token)) {
        /*
         * Aqui NÃO se recarrega a página, e isso é o oposto do que parece.
         *
         * Este caminho é o da ABERTURA, e ele roda enquanto o app está
         * subindo: o `useAuth` acabou de disparar `/auth/refresh_token` e a
         * resposta ainda não chegou. Recarregar aí atropela a própria
         * renovação — e, pior, **queima a trava de 30s** do
         * `recarregarUmaVez`: no carregamento seguinte a recarga é suprimida,
         * o `getSocket` devolve um `DummySocket` e a aba fica sem tempo real
         * até alguém apertar F5 de novo. Era assim que a lista parava de se
         * mexer sozinha e o card não saía da Equipe ao finalizar.
         *
         * Devolver `DummySocket` sem tocar em `currentCompanyId` deixa a
         * próxima chamada tentar de novo — e ela acontece: os efeitos que
         * abrem socket dependem de `user`, que chega junto com o token novo.
         *
         * O que se faz é PEDIR a renovação. `renovarToken` é deduplicado, então
         * chamar junto com a renovação de abertura do `useAuth` não vira duas
         * requisições. Sem esta linha, uma abertura FORA do boot — trocar de
         * tela horas depois — encontrava o token vencido e ficava esperando um
         * gatilho que já tinha passado.
         */
        console.warn(
          "socket nao aberto: o token guardado venceu; renovando a sessao antes de tentar de novo"
        );
        renovarToken();
        return new DummySocket();
      }

      this.currentCompanyId = companyId;
      this.currentUserId = userId;

      this.currentSocket = openSocket(process.env.REACT_APP_BACKEND_URL, {
        /*
         * Abre por polling e SOBE para WebSocket (o padrão do socket.io).
         * Desde o atendechat estava travado em `["polling"]`: cada evento do
         * servidor esperava uma requisição HTTP pendente, e numa rajada de
         * mensagens a segunda só saía depois de o navegador abrir outra — com
         * a VPS a ~120 ms daqui, isso era atraso visível. O WebSocket passa
         * pelo Traefik (testado em 2026-10-30); se um proxy no caminho do
         * cliente o bloquear, a conexão segue no polling de antes.
         */
        transports: ["polling", "websocket"],
        pingTimeout: 18000,
        pingInterval: 18000,
        query: { token },
      });

      /*
       * ANTES de cada reconexão, reapresenta o token ATUAL.
       *
       * O `query` do socket.io é montado uma vez, na criação, e reusado em toda
       * tentativa — inclusive nas automáticas, que são a maioria (queda de rede,
       * notebook que dormiu, backend reiniciado num deploy). Sem reescrever o
       * `query` aqui, o navegador reapresenta o token velho indefinidamente, o
       * servidor derruba a conexão com "jwt expired" e a tela para de receber
       * qualquer evento: o card não sai da lista ao finalizar, a mensagem nova
       * não aparece, nada se move — e só o F5 resolve, porque ele recarrega o
       * app com o token que o axios já tinha renovado.
       *
       * Este é o ponto que conserta o caso comum: o token novo JÁ ESTÁ no
       * localStorage, só não estava sendo lido.
       */
      this.currentSocket.io.on("reconnect_attempt", () => {
        const atual = lerTokenGuardado();
        if (tokenUtilizavel(atual)) {
          this.currentSocket.io.opts.query = { token: atual };
          return;
        }
        /*
         * O token guardado também venceu — e aqui a resposta NÃO é recarregar.
         *
         * Recarregar era o primeiro movimento, e ele custa caro: leva junto o
         * que a pessoa estava digitando e pisca a tela inteira por causa de um
         * cabeçalho. Pior, é justamente o caso COMUM da aba parada — o
         * navegador CONGELA aba em segundo plano, e aba congelada não roda
         * temporizador nenhum: o relógio de renovação do `useAuth` não dispara,
         * o token vence sem ninguém ter mexido em nada, e a volta para a aba
         * era uma recarga.
         *
         * Renovar por HTTP resolve sem recarregar: esta tentativa falha, o
         * socket.io tenta de novo em alguns segundos, e aí o token novo já está
         * no `opts.query`. A recarga vira ÚLTIMO recurso, para quando nem a
         * renovação funcionar — e aí a sessão acabou de verdade.
         */
        renovarToken().then((novo) => {
          if (novo) {
            this.currentSocket.io.opts.query = { token: novo };
            return;
          }
          this.recarregarUmaVez(
            "token vencido e a renovacao falhou na reconexao do socket"
          );
        });
      });

      this.currentSocket.on("disconnect", (reason) => {
        console.warn(`socket disconnected because: ${reason}`);

        /*
         * `io server disconnect` é o servidor nos derrubando (token recusado, por
         * exemplo) e o socket.io NÃO reconecta sozinho nesse caso — a reconexão
         * tem de partir daqui. Nas outras razões ("transport close" de um deploy,
         * "ping timeout" de rede) ele reconecta por conta própria, e o
         * `reconnect_attempt` acima já cuida do token.
         */
        if (reason === "io server disconnect") {
          const atual = lerTokenGuardado();
          if (tokenUtilizavel(atual)) {
            this.currentSocket.io.opts.query = { token: atual };
            this.currentSocket.connect();
            return;
          }

          // Mesma ordem do `reconnect_attempt`: renovar primeiro, recarregar só
          // se não der. A diferença é que aqui a reconexão tem de partir daqui —
          // neste motivo o socket.io não tenta sozinho.
          renovarToken().then((novo) => {
            if (!novo) {
              this.recarregarUmaVez(
                "servidor recusou o socket e a renovacao do token falhou"
              );
              return;
            }
            this.currentSocket.io.opts.query = { token: novo };
            this.currentSocket.connect();
          });
        }
      });

      this.currentSocket.on("connect", (...params) => {
        console.warn("socket connected", params);
      })
      
      // Havia aqui um `onAny` com `console.debug` de TODO evento: o console
      // segura cada payload (e o socket) na memória enquanto a aba vive — num
      // painel que fica aberto o dia inteiro.
      
      this.onReady(() => {
        this.socketReady = true;
      });

    }
    
    /*
     * Nunca entregar um ManagedSocket sem socket por baixo: o construtor dele
     * faz `rawSocket.on(...)` de cara, e o erro sobe até o error boundary —
     * a tela inteira vira "Algo deu errado". Sem socket, a aba fica sem tempo
     * real até a próxima tentativa, que é degradar, não quebrar.
     */
    if (!this.currentSocket) {
      return new DummySocket();
    }

    return new ManagedSocket(this);
  },
  
  onReady: function( callbackReady ) {
    if (this.socketReady) {
      callbackReady();
      return
    }
    
    this.currentSocket.once("ready", () => {
      callbackReady();
    });
  },

};

const SocketContext = createContext()

export { SocketContext, SocketManager };
