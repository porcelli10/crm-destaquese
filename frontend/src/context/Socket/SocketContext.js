import { createContext } from "react";
import openSocket from "socket.io-client";
import jwt from "jsonwebtoken";

class ManagedSocket {
  constructor(socketManager) {
    this.socketManager = socketManager;
    this.rawSocket = socketManager.currentSocket;
    this.callbacks = [];
    this.joins = [];

    this.rawSocket.on("connect", () => {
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
    });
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
  
  disconnect() {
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
  on(..._) {}
  off(..._) {}
  emit(..._) {}
  disconnect() {}
}

/**
 * O token do socket, lido do `localStorage` AGORA.
 *
 * Sempre relido, nunca guardado numa variável: o axios renova o token em
 * `localStorage` quando ele vence (ver o interceptor em `services/api`), e o
 * socket precisa reapresentar o novo. Guardado numa closure, ele reapresenta o
 * vencido a cada reconexão, para sempre — foi exatamente o que aconteceu em
 * 2026-08-20, com 13 rejeições de "jwt expired" no mesmo minuto e a lista de
 * atendimentos congelada até o F5.
 */
const lerTokenGuardado = () => {
  try {
    return JSON.parse(localStorage.getItem("token"));
  } catch (e) {
    return null;
  }
};

/** Quando o token expira, em milissegundos. 0 = não dá para saber. */
const venceEm = (token) => {
  if (!token) return 0;
  const { exp } = jwt.decode(token) ?? {};
  return exp ? exp * 1000 : 0;
};

/**
 * O token serve para abrir socket? A pergunta é **só se ele já venceu**, e a
 * margem é de segundos, não de minutos.
 *
 * ## Uma margem de 3 minutos aqui recarregava o painel a cada 15 (2026-08-20)
 *
 * A primeira versão exigia `Date.now() < exp - 3min` para considerar o token
 * utilizável, e mandava recarregar a página quando não fosse. **O JWT deste
 * projeto vive 15 minutos** (`config/auth.expiresIn`): nos últimos 3 de cada
 * 15 — 20% do tempo — o painel se recarregava sozinho. E ao voltar, se o
 * `localStorage` ainda tivesse o mesmo token, recarregava de novo, em laço.
 *
 * A margem fazia sentido para uma decisão que este arquivo não toma ("vale a
 * pena renovar antes de usar?"). Para a decisão que ele toma — abrir a conexão
 * ou desistir e recarregar o app inteiro — o único critério honesto é o token
 * ter **de fato vencido**. Um token com dois minutos de vida abre socket
 * normalmente, e quem renova é o interceptor do axios, no seu tempo.
 *
 * Os 5 segundos cobrem relógio de máquina levemente adiantado; não são margem
 * de renovação.
 *
 * **`exp` ausente NÃO é motivo para recarregar.** Token que não diz quando
 * vence é decisão do servidor: mandamos e ele que recuse. Tratar como vencido
 * põe o app em laço de reload por causa de um formato que não conhecemos.
 */
const TOLERANCIA_DE_RELOGIO = 5 * 1000;

const tokenVencido = (token) => {
  const fim = venceEm(token);
  if (!token) return true;
  if (!fim) return false; // sem `exp`: quem decide é o servidor
  return Date.now() >= fim - TOLERANCIA_DE_RELOGIO;
};

const tokenUtilizavel = (token) => Boolean(token) && !tokenVencido(token);

const SocketManager = {
  currentCompanyId: -1,
  currentUserId: -1,
  currentSocket: null,
  socketReady: false,
  jaRecarregou: false,

  /**
   * Recarrega a página UMA vez.
   *
   * O caminho de recuperação é o próprio reload (ele refaz o login pelo refresh
   * token). Sem trava, um token que não renova produz reload em laço — a tela
   * pisca para sempre e fica pior do que congelada.
   *
   * **São duas travas, e a segunda é a que importa.** `jaRecarregou` é um campo
   * do objeto: ele morre justamente no reload, então sozinho não impede nada
   * entre um carregamento e o seguinte — que é a forma que o laço tomou em
   * 2026-08-20. O `sessionStorage` sobrevive ao reload e é o que corta o ciclo:
   * recarregou agora, não recarrega de novo nos próximos 30 segundos.
   *
   * Trinta segundos é folgado para o app subir e o axios renovar o token, e
   * curto o bastante para não atrapalhar uma recuperação legítima mais tarde.
   * `sessionStorage` e não `localStorage`: é estado desta aba, e duas abas
   * abertas não devem travar uma à outra.
   */
  recarregarUmaVez: function(motivo) {
    if (this.jaRecarregou) return;

    try {
      const ultimo = Number(sessionStorage.getItem("socketRecarregouEm")) || 0;
      if (Date.now() - ultimo < 30 * 1000) {
        console.warn("recarga suprimida (acabou de recarregar): " + motivo);
        this.jaRecarregou = true;
        return;
      }
      sessionStorage.setItem("socketRecarregouEm", String(Date.now()));
    } catch (e) {
      // sessionStorage bloqueado (aba anônima com restrição): sobra a trava de
      // memória, que já era o comportamento anterior.
    }

    this.jaRecarregou = true;
    console.warn("recarregando: " + motivo);
    setTimeout(() => window.location.reload(), 1000);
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
      }

      let token = lerTokenGuardado();

      if (!token) {
        return new DummySocket();
      }

      if (!tokenUtilizavel(token)) {
        // `recarregarUmaVez`, e NUNCA `window.location.reload()` solto: era
        // este caminho que ficava fora da trava e produzia o laço de reload.
        // Todo reload deste arquivo passa por lá, sem exceção.
        this.recarregarUmaVez("token vencido ao abrir o socket");
        return new DummySocket();
      }

      this.currentCompanyId = companyId;
      this.currentUserId = userId;

      this.currentSocket = openSocket(process.env.REACT_APP_BACKEND_URL, {
        transports: ["polling"],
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
        // O token guardado também venceu: não adianta insistir. Recarregar é o
        // que dispara o fluxo de renovação do app.
        this.recarregarUmaVez("token vencido na reconexão do socket");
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
          if (!tokenUtilizavel(atual)) {
            this.recarregarUmaVez("servidor recusou o socket e o token venceu");
            return;
          }
          this.currentSocket.io.opts.query = { token: atual };
          this.currentSocket.connect();
        }
      });

      this.currentSocket.on("connect", (...params) => {
        console.warn("socket connected", params);
      })
      
      this.currentSocket.onAny((event, ...args) => {
        console.debug("Event: ", { socket: this.currentSocket, event, args });
      });
      
      this.onReady(() => {
        this.socketReady = true;
      });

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
